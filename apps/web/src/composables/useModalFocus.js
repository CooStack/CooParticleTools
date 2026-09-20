import { nextTick, onBeforeUnmount, watch } from 'vue';

export function useModalFocus(open, element, close) {
  let previousFocus = null;
  function onKeydown(event) {
    if (event.key === 'Escape') {
      // The shared listbox owns Escape while its popup is open.
      if (event.defaultPrevented || document.querySelector('.cp-select-open')) return;
      event.preventDefault();
      close();
      return;
    }
    if (event.key !== 'Tab') return;
    const controls = [...(element.value?.querySelectorAll(
      'button:not([disabled]), input:not([disabled]), select:not([disabled]), [href], [tabindex="0"]'
    ) || [])].filter((node) => node.getClientRects().length && node.tabIndex >= 0);
    const first = controls[0];
    const last = controls.at(-1);
    if (!first) {
      event.preventDefault();
      element.value?.focus();
    } else if (event.shiftKey && (document.activeElement === first || !element.value.contains(document.activeElement))) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && (document.activeElement === last || !element.value.contains(document.activeElement))) {
      event.preventDefault();
      first.focus();
    }
  }
  watch(open, async (value) => {
    document.removeEventListener('keydown', onKeydown);
    if (value) {
      previousFocus = document.activeElement;
      await nextTick();
      if (!open.value) return;
      element.value?.focus();
      document.addEventListener('keydown', onKeydown);
    } else {
      previousFocus?.isConnected && previousFocus.focus();
    }
  });
  onBeforeUnmount(() => document.removeEventListener('keydown', onKeydown));
}
