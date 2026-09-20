import { sameTreeSiblings, type TreeAddress } from './model.ts';

export interface TreeDragView {
    source: string | null;
    target: string | null;
    after: boolean;
}

export interface TreeDragOptions {
    root: HTMLElement;
    stack: HTMLElement;
    rowAt(element: Element): { key: string; address: TreeAddress; element: HTMLElement } | null;
    publish(value: TreeDragView): void;
    reorder(source: TreeAddress, target: TreeAddress, after: boolean): void;
}

// Pointer capture is tied to the Vue handle; only the temporary global gesture
// listeners are imperative, and every completion path releases them.
export function beginTreeDrag(
    event: PointerEvent, key: string, source: TreeAddress, options: TreeDragOptions,
    suppressClick: () => void
): () => void {
    const handle = event.currentTarget;
    if (!(handle instanceof HTMLElement) || event.button !== 0) return () => {};
    event.preventDefault();
    event.stopPropagation();
    handle.setPointerCapture(event.pointerId);
    const start = { x: event.clientX, y: event.clientY };
    let pointer = start;
    let active = false;
    let ended = false;
    let frame = 0;
    let destination: TreeAddress | null = null;
    let targetKey: string | null = null;
    let after = false;
    const updateTarget = () => {
        destination = null;
        targetKey = null;
        const element = document.elementFromPoint(pointer.x, pointer.y);
        const target = element && options.root.contains(element) ? options.rowAt(element) : null;
        if (target && sameTreeSiblings(source, target.address)) {
            destination = target.address;
            targetKey = target.key;
            const rect = target.element.getBoundingClientRect();
            after = pointer.y >= rect.y + rect.height / 2;
        }
        options.publish({ source: key, target: targetKey, after });
    };
    const scroll = () => {
        if (!active || ended) return;
        const rect = options.stack.getBoundingClientRect();
        if (pointer.x >= rect.left && pointer.x <= rect.right) {
            if (pointer.y < rect.top + 32) options.stack.scrollTop -= 10;
            if (pointer.y > rect.bottom - 32) options.stack.scrollTop += 10;
        }
        updateTarget();
        frame = requestAnimationFrame(scroll);
    };
    const move = (next: PointerEvent) => {
        if (next.pointerId !== event.pointerId) return;
        pointer = { x: next.clientX, y: next.clientY };
        if (!active && Math.hypot(pointer.x - start.x, pointer.y - start.y) < 5) return;
        if (!active) {
            active = true;
            document.body.classList.add('reordering-composition');
            frame = requestAnimationFrame(scroll);
        }
        next.preventDefault();
        updateTarget();
    };
    const finish = (commit = false) => {
        if (ended) return;
        ended = true;
        cancelAnimationFrame(frame);
        document.body.classList.remove('reordering-composition');
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', up);
        window.removeEventListener('pointercancel', pointerCancel);
        window.removeEventListener('keydown', keydown, true);
        window.removeEventListener('blur', cancel);
        handle.removeEventListener('lostpointercapture', cancel);
        if (handle.hasPointerCapture(event.pointerId)) handle.releasePointerCapture(event.pointerId);
        options.publish({ source: null, target: null, after: false });
        if (active) suppressClick();
        if (commit && active && destination) options.reorder(source, destination, after);
    };
    const up = (next: PointerEvent) => {
        if (next.pointerId === event.pointerId) finish(true);
    };
    const cancel = () => finish();
    const pointerCancel = (next: PointerEvent) => {
        if (next.pointerId === event.pointerId) cancel();
    };
    const keydown = (next: KeyboardEvent) => {
        if (next.key !== 'Escape') return;
        next.preventDefault();
        next.stopImmediatePropagation();
        cancel();
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', pointerCancel);
    window.addEventListener('keydown', keydown, true);
    window.addEventListener('blur', cancel);
    handle.addEventListener('lostpointercapture', cancel);
    return cancel;
}
