export const PARTICLE_SCALE_PIVOTS = [
  { id: 'CENTER', label: '中心' },
  { id: 'TOP_LEFT', label: '左上角' },
  { id: 'TOP', label: '上边中点' },
  { id: 'TOP_RIGHT', label: '右上角' },
  { id: 'LEFT', label: '左边中点' },
  { id: 'RIGHT', label: '右边中点' },
  { id: 'BOTTOM_LEFT', label: '左下角' },
  { id: 'BOTTOM', label: '下边中点' },
  { id: 'BOTTOM_RIGHT', label: '右下角' }
];

export function isParticleScalePivot(value) {
  return PARTICLE_SCALE_PIVOTS.some(item => item.id === value);
}
