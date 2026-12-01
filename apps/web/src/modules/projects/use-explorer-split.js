import { computed, onMounted, onBeforeUnmount, ref, watch } from 'vue';

const preference = 'particleWorkspaceExplorerWidth';
const defaultWidth = 288;

export function useExplorerSplit(host, shell) {
  const width = ref(defaultWidth);
  const hostWidth = ref(0);
  const resizing = ref(false);
  let observer;
  let gesture;
  let changed = false;

  const minimum = computed(() => hostWidth.value && hostWidth.value < 640 ? 152 : 188);
  const maximum = computed(() => Math.max(minimum.value, Math.min(560,
    hostWidth.value && hostWidth.value < 860 ? hostWidth.value * .48 : (hostWidth.value || 1120) - 440)));
  const clamp = (value) => Math.round(Math.max(minimum.value, Math.min(maximum.value, value)));
  const visibleWidth = computed(() => clamp(width.value));

  function persist() {
    shell?.writePreferences?.(preference, width.value)?.catch(() => {});
  }

  function startResize(event) {
    if (event.button !== 0 || gesture) return;
    event.preventDefault();
    event.currentTarget.focus();
    event.currentTarget.setPointerCapture(event.pointerId);
    gesture = { pointerId: event.pointerId, x: event.clientX, width: visibleWidth.value };
    changed = true;
    resizing.value = true;
  }

  function moveResize(event) {
    if (gesture?.pointerId !== event.pointerId) return;
    width.value = clamp(gesture.width + event.clientX - gesture.x);
  }

  function finishResize(event) {
    if (gesture?.pointerId !== event.pointerId) return;
    gesture = null;
    resizing.value = false;
    persist();
  }

  function resizeWithKey(event) {
    const step = event.shiftKey ? 48 : 16;
    const widths = {
      ArrowLeft: visibleWidth.value - step, ArrowRight: visibleWidth.value + step,
      Home: minimum.value, End: maximum.value
    };
    if (!Object.hasOwn(widths, event.key)) return;
    event.preventDefault();
    changed = true;
    width.value = clamp(widths[event.key]);
    persist();
  }

  watch(host, (element, previous) => {
    if (!observer) return;
    if (previous) observer.unobserve(previous);
    if (element) {
      hostWidth.value = element.clientWidth;
      observer.observe(element);
    }
  });

  onMounted(async () => {
    observer = new ResizeObserver(([entry]) => { hostWidth.value = entry.contentRect.width; });
    if (host.value) {
      hostWidth.value = host.value.clientWidth;
      observer.observe(host.value);
    }
    try {
      const result = await shell?.readPreferences?.(preference);
      if (!changed && result?.ok && Number.isFinite(result.value)) width.value = result.value;
    } catch {
      // The divider remains usable without a saved preference.
    }
  });
  onBeforeUnmount(() => observer?.disconnect());

  return { visibleWidth, minimum, maximum, resizing, startResize, moveResize, finishResize, resizeWithKey };
}
