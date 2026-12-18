import type { DisplayKey, DisplayTrack, Property, Properties } from './scene';

export interface TimelineKeyRef {
  track: DisplayTrack;
  key: DisplayKey;
}

export interface TimelineClipboardKey {
  nodeId: string;
  property: Property;
  offset: number;
  value: Properties[Property];
  interpolation: DisplayKey['interpolation'];
  handles?: number[];
}

export interface TimelineMovePlan {
  ok: boolean;
  reason?: 'range' | 'collision';
  moves: Array<{ ref: TimelineKeyRef; from: number; to: number }>;
}

export interface TimelinePastePlan {
  ok: boolean;
  reason?: 'range' | 'collision';
  entries: Array<{ track: DisplayTrack | undefined; item: TimelineClipboardKey; tick: number }>;
}

function cloneValue<T>(value: T): T {
  if (value && typeof value === 'object') return JSON.parse(JSON.stringify(value)) as T;
  return value;
}

/** Return the selected time span without depending on DOM or Vue state. */
export function timelineRange(refs: readonly TimelineKeyRef[]): { start: number; end: number } | undefined {
  if (!refs.length) return undefined;
  let start = Infinity;
  let end = -Infinity;
  for (const { key } of refs) {
    start = Math.min(start, key.tick);
    end = Math.max(end, key.tick);
  }
  return { start, end };
}

/**
 * Plan a group move. Keys are checked against unselected keys on each track,
 * so a failed move leaves the caller free to keep the whole gesture unchanged.
 */
export function planTimelineMove(refs: readonly TimelineKeyRef[], delta: number, duration: number): TimelineMovePlan {
  if (!refs.length || !Number.isSafeInteger(delta)) return { ok: false, reason: 'range', moves: [] };
  const selectedByTrack = new Map<DisplayTrack, Set<DisplayKey>>();
  for (const ref of refs) {
    const selected = selectedByTrack.get(ref.track) ?? new Set<DisplayKey>();
    selected.add(ref.key);
    selectedByTrack.set(ref.track, selected);
  }
  const moves: TimelineMovePlan['moves'] = [];
  for (const ref of refs) {
    const next = ref.key.tick + delta;
    if (next < 0 || next > duration) return { ok: false, reason: 'range', moves: [] };
    moves.push({ ref, from: ref.key.tick, to: next });
  }
  for (const [track, selected] of selectedByTrack) {
    const occupied = new Set(track.keys.filter(key => !selected.has(key)).map(key => key.tick));
    const next = new Set<number>();
    for (const move of moves.filter(item => item.ref.track === track)) {
      if (occupied.has(move.to) || next.has(move.to)) return { ok: false, reason: 'collision', moves: [] };
      next.add(move.to);
    }
  }
  return { ok: true, moves };
}

export function makeTimelineClipboard(refs: readonly TimelineKeyRef[]): TimelineClipboardKey[] {
  const range = timelineRange(refs);
  if (!range) return [];
  return refs.map(({ track, key }) => ({
    nodeId: track.nodeId,
    property: track.property,
    offset: key.tick - range.start,
    value: cloneValue(key.value),
    interpolation: key.interpolation,
    ...(key.handles ? { handles: [...key.handles] } : {})
  }));
}

/** Plan a paste, retaining each track and the offsets from the copied group. */
export function planTimelinePaste(
  clipboard: readonly TimelineClipboardKey[],
  tracks: readonly DisplayTrack[],
  nodeId: string,
  tick: number,
  duration: number
): TimelinePastePlan {
  if (!clipboard.length || !Number.isSafeInteger(tick)) return { ok: false, reason: 'range', entries: [] };
  const entries: TimelinePastePlan['entries'] = [];
  const occupied = new Map<string, Set<number>>();
  for (const track of tracks) occupied.set(`${track.nodeId}:${track.property}`, new Set(track.keys.map(key => key.tick)));
  for (const item of clipboard) {
    const at = tick + item.offset;
    if (at < 0 || at > duration) return { ok: false, reason: 'range', entries: [] };
    const key = `${nodeId}:${item.property}`;
    const used = occupied.get(key) ?? new Set<number>();
    if (used.has(at)) return { ok: false, reason: 'collision', entries: [] };
    used.add(at);
    occupied.set(key, used);
    entries.push({ track: tracks.find(track => track.nodeId === nodeId && track.property === item.property), item, tick: at });
  }
  return { ok: true, entries };
}

export function cloneTimelineKey(item: TimelineClipboardKey, tick: number): DisplayKey {
  return {
    tick,
    value: cloneValue(item.value),
    interpolation: item.interpolation,
    ...(item.handles ? { handles: [...item.handles] } : {})
  };
}
