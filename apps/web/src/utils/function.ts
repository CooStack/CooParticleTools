export function debounce<Args extends unknown[]>(fn: (...args: Args) => unknown, wait = 300) {
  let timer: number | null = null;

  const wrapped = (...args: Args): void => {
    if (timer) clearTimeout(timer);
    timer = window.setTimeout(() => fn(...args), wait);
  };

  wrapped.cancel = () => {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
  };

  return wrapped;
}
