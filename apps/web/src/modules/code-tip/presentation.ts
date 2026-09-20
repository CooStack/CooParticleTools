import { t } from './i18nZhCN.ts';

export type StatusTone = 'idle' | 'busy' | 'ok' | 'warn' | 'error';
export interface PanelStatus { message: string; tone: StatusTone }
export interface PanelProblem {
  source?: string;
  severity?: string;
  message?: string;
  line?: number;
  column?: number;
  endLine?: number;
  endColumn?: number;
  code?: string | number;
  explain?: string;
}
export interface ConsoleRow { id: number; level: string; text: string }

export function locationText(problem: PanelProblem): string {
  return problem.line ? `L${problem.line}:C${problem.column || 1}` : 'L?';
}

export function localizedSeverity(level?: string): string {
  switch (String(level || '').toLowerCase()) {
    case 'error': return t('common.error');
    case 'warning':
    case 'warn': return t('common.warning');
    case 'info': return t('common.info');
    default: return t('common.hint');
  }
}

export function sortProblems(problems: readonly PanelProblem[]): PanelProblem[] {
  const weight: Record<string, number> = { error: 0, warning: 1, info: 2, hint: 3 };
  return [...problems].sort((a, b) =>
    (weight[a.severity || ''] ?? 99) - (weight[b.severity || ''] ?? 99)
    || (a.line || 0) - (b.line || 0)
    || (a.column || 0) - (b.column || 0));
}

export function consoleText(args: unknown): string {
  return Array.isArray(args) ? args.join(' ') : String(args || '');
}
