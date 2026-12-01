import { createParticlePath, createPathPresets, normalizeParticlePath, validateParticlePath } from './path.js';

export function normalizeEmitterPreviewMotion(raw) {
  if (!raw || !Array.isArray(raw.points) || raw.points.some(point => !point || typeof point !== 'object')) return createParticlePath();
  const path = normalizeParticlePath(raw);
  const motion = {
    ...createParticlePath(),
    enabled: path.enabled,
    points: path.points,
    closed: path.closed,
    segmentType: path.segmentType,
    playMode: path.playMode,
    progressMode: path.progressMode,
    playPeriodTicks: path.playPeriodTicks,
    binding: path.binding
  };
  return motion.playPeriodTicks >= 1 && !validateParticlePath(motion).length ? motion : createParticlePath();
}

export function createEmitterMotionPresets() {
  const paths = createPathPresets();
  const line = paths.find(preset => preset.id === 'line');
  const ring = paths.find(preset => preset.id === 'ring');
  return [
    line,
    { ...ring, path: { ...ring.path, playMode: 'LOOP', progressMode: 'PARAMETER' } },
    { ...line, id: 'ping-pong', name: '往返', path: { ...line.path, playMode: 'PING_PONG' } }
  ];
}
