import type { DisplayKey, NodeKind } from '../../modules/display/scene';

export const nodeIcons = {
  group: 'folder', anchor: 'magnet', item: 'coo-item', block: 'coo-block'
} satisfies Record<NodeKind, string>;

export const interpolationModes = {
  hold: { label: '保持', icon: 'coo-hold' },
  linear: { label: '线性', icon: 'coo-line-segment' },
  bezier: { label: '贝塞尔', icon: 'spline' }
} satisfies Record<DisplayKey['interpolation'], { label: string; icon: string }>;
