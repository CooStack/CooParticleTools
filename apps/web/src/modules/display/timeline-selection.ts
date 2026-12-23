import type { DisplayKey, DisplayTrack, Property } from './project.ts';

export interface TimelineKeyRef {
  track: DisplayTrack;
  key: DisplayKey;
}

export interface TimelineClipboardKey extends Omit<DisplayKey, 'tick'> {
  property: Property;
  offset: number;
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

export const discreteProperties = new Set<Property>(['visible', 'state', 'resource']);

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
  const selected = new Set(refs.map(ref => ref.key));
  const occupied = new Map<DisplayTrack, Set<number>>();
  const moves: TimelineMovePlan['moves'] = [];
  for (const ref of refs) {
    const next = ref.key.tick + delta;
    if (next < 0 || next > duration) return { ok: false, reason: 'range', moves: [] };
    let used = occupied.get(ref.track);
    if (!used) {
      used = new Set(ref.track.keys.filter(key => !selected.has(key)).map(key => key.tick));
      occupied.set(ref.track, used);
    }
    if (used.has(next)) return { ok: false, reason: 'collision', moves: [] };
    used.add(next);
    moves.push({ ref, from: ref.key.tick, to: next });
  }
  return { ok: true, moves };
}

function copyFields({ value, interpolation, handles }: Omit<DisplayKey, 'tick'>) {
  return {
    value: typeof value === 'object' ? { ...value } : value,
    interpolation,
    ...(handles && { handles: [...handles] })
  };
}

export function makeTimelineClipboard(refs: readonly TimelineKeyRef[]): TimelineClipboardKey[] {
  const range = timelineRange(refs);
  if (!range) return [];
  return refs.map(({ track, key }) => ({
    property: track.property,
    offset: key.tick - range.start,
    ...copyFields(key)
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
  const targets = new Map(tracks.filter(t => t.nodeId === nodeId).map(track => [track.property, track]));
  const occupied = new Map<Property, Set<number>>();
  for (const item of clipboard) {
    const at = tick + item.offset;
    if (at < 0 || at > duration) return { ok: false, reason: 'range', entries: [] };
    const track = targets.get(item.property);
    const used = occupied.get(item.property) ?? new Set(track?.keys.map(key => key.tick));
    if (used.has(at)) return { ok: false, reason: 'collision', entries: [] };
    used.add(at);
    occupied.set(item.property, used);
    entries.push({ track, item, tick: at });
  }
  return { ok: true, entries };
}

export function cloneTimelineKey(item: TimelineClipboardKey, tick: number): DisplayKey {
  return { tick, ...copyFields(item) };
}

/** Prefer the next free span, then wrap. Never scan an empty timeline one tick at a time. */
export function duplicateStart(items: TimelineClipboardKey[], tracks: DisplayTrack[], preferred: number, duration: number) {
  const occupied = new Map(tracks.map(t => [t.property, new Set(t.keys.map(k => k.tick))]));
  const last = duration - items.reduce((max, item) => Math.max(max, item.offset), 0);
  const start = Math.ceil(preferred);
  const available = (tick: number) => items.every(item => !occupied.get(item.property)?.has(tick + item.offset));
  for (let tick = start; tick <= last; tick++) if (available(tick)) return tick;
  for (let tick = 0; tick < start && tick <= last; tick++) if (available(tick)) return tick;
}
