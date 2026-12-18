export interface DisplayPointsSnapshot {
  state: object;
  name: string;
  kotlinEndMode: string;
}

export interface DisplayPointsSession {
  initial: DisplayPointsSnapshot;
  save: (snapshot: DisplayPointsSnapshot) => Promise<boolean>;
  connected: (read: () => DisplayPointsSnapshot, flush: () => Promise<boolean>) => void;
}

export interface DisplayPointsRequest {
  source: Window;
  token: string;
  session?: DisplayPointsSession;
}

export const displayPointsRequest = 'coo-display-points-request';

export function getDisplayPointsSession(): DisplayPointsSession | undefined {
  const query = new URLSearchParams(location.search);
  if (query.get('pointsBuilderContext') !== 'display') return;
  const detail: DisplayPointsRequest = { source: window, token: query.get('session') || '' };
  window.parent.dispatchEvent(new CustomEvent(displayPointsRequest, { detail }));
  if (!detail.session) throw new Error('找不到对应的 Display 排列编辑会话');
  return detail.session;
}
