import type { InjectionKey } from 'vue';

export const beginNumericScrub: InjectionKey<(cancel: () => void) => () => void> = Symbol('beginNumericScrub');
