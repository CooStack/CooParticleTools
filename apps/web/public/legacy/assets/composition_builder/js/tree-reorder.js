function pathForNode(nodes, target, prefix = []) {
    for (let index = 0; index < nodes.length; index++) {
        const path = [...prefix, index];
        if (nodes[index] === target) return path;
        const nested = pathForNode(nodes[index].children || [], target, path);
        if (nested) return nested;
    }
    return null;
}

// Reorder siblings only: moving between parents changes binding/animation semantics.
export function reorderTreeSiblings(app, source, destination, after = false) {
    if (source.cardId !== destination.cardId && (source.path.length || destination.path.length)) return false;
    if (source.path.length !== destination.path.length) return false;
    if (source.path.slice(0, -1).join('.') !== destination.path.slice(0, -1).join('.')) return false;
    const card = app.getCardById(source.cardId);
    if (!card) return false;
    const parent = source.path.length > 1 ? app.getShapeNodeByPath(card, source.path.slice(0, -1)) : card;
    const list = source.path.length ? (parent === card ? card.shapeChildren : parent?.children) : app.state.cards;
    if (!Array.isArray(list)) return false;
    const from = source.path.length ? source.path.at(-1) : list.indexOf(card);
    const target = destination.path.length ? destination.path.at(-1) : list.findIndex(item => item.id === destination.cardId);
    if (from < 0 || target < 0 || from >= list.length || target >= list.length) return false;
    let to = target + Number(after);
    if (from < to) to--;
    if (to === from) return false;
    const selectedNode = card.viewPath?.length ? app.getShapeNodeByPath(card, card.viewPath) : null;
    app.pushHistory();
    list.splice(to, 0, list.splice(from, 1)[0]);
    if (selectedNode) card.viewPath = pathForNode(card.shapeChildren, selectedNode) || [];
    app.treeCollapsed.clear();
    app.afterStructureMutate({ rerenderProject: false, rerenderCards: true, rebuildPreview: true });
    return true;
}

export function installTreeReordering(app) {
    const root = app.dom.compositionLayersRoot;
    const address = row => {
        const pick = row?.querySelector('.composition-tree-pick');
        return pick ? {
            cardId: pick.dataset.treeCard || pick.dataset.cardId,
            path: pick.dataset.treePath ? pick.dataset.treePath.split('.').map(Number) : []
        } : null;
    };
    root.addEventListener('pointerdown', event => {
        const handle = event.target.closest('.tree-handle');
        if (!handle || event.button !== 0) return;
        const sourceRow = handle.closest('.composition-tree-row');
        const source = address(sourceRow);
        if (!source) return;
        event.preventDefault();
        event.stopPropagation();
        handle.setPointerCapture(event.pointerId);
        const start = { x: event.clientX, y: event.clientY };
        let active = false, destination = null, marked = null, after = false, frame = 0;
        let pointer = { x: event.clientX, y: event.clientY };
        const clearMark = () => {
            marked?.classList.remove('tree-drop-before', 'tree-drop-after');
            marked = null;
            destination = null;
        };
        const updateTarget = () => {
            clearMark();
            const row = document.elementFromPoint(pointer.x, pointer.y)?.closest('.composition-tree-row');
            if (!row || !root.contains(row)) return;
            const next = address(row);
            if (!next || next.path.length !== source.path.length
                || (source.path.length && (next.cardId !== source.cardId
                    || next.path.slice(0, -1).join('.') !== source.path.slice(0, -1).join('.')))) return;
            destination = next;
            marked = row;
            const rect = row.getBoundingClientRect();
            after = pointer.y >= rect.y + rect.height / 2;
            row.classList.add(after ? 'tree-drop-after' : 'tree-drop-before');
        };
        const scroll = () => {
            if (!active) return;
            const stack = root.querySelector('.layer-stack');
            const rect = stack.getBoundingClientRect();
            if (pointer.x >= rect.left && pointer.x <= rect.right) {
                if (pointer.y < rect.top + 32) stack.scrollTop -= 10;
                if (pointer.y > rect.bottom - 32) stack.scrollTop += 10;
            }
            updateTarget();
            frame = requestAnimationFrame(scroll);
        };
        const move = next => {
            pointer = { x: next.clientX, y: next.clientY };
            if (!active && Math.hypot(pointer.x - start.x, pointer.y - start.y) < 5) return;
            if (!active) {
                active = true;
                sourceRow.classList.add('tree-drag-source');
                document.body.classList.add('reordering-composition');
                frame = requestAnimationFrame(scroll);
            }
            next.preventDefault();
            updateTarget();
        };
        const finish = next => {
            const target = destination;
            cancelAnimationFrame(frame);
            clearMark();
            sourceRow.classList.remove('tree-drag-source');
            document.body.classList.remove('reordering-composition');
            window.removeEventListener('pointermove', move);
            window.removeEventListener('pointerup', finish);
            window.removeEventListener('pointercancel', cancel);
            window.removeEventListener('keydown', keydown, true);
            handle.removeEventListener('lostpointercapture', cancel);
            if (handle.hasPointerCapture(event.pointerId)) handle.releasePointerCapture(event.pointerId);
            if (active) {
                // Suppress the click following a drag without swallowing later selections.
                root.addEventListener('click', suppressClick, { capture: true, once: true });
                setTimeout(() => root.removeEventListener('click', suppressClick, true), 0);
            }
            if (next?.type === 'pointerup' && active && target) reorderTreeSiblings(app, source, target, after);
        };
        const suppressClick = next => { next.preventDefault(); next.stopImmediatePropagation(); };
        const cancel = () => finish();
        const keydown = next => {
            if (next.key === 'Escape') {
                next.preventDefault();
                next.stopImmediatePropagation();
                cancel();
            }
        };
        window.addEventListener('pointermove', move);
        window.addEventListener('pointerup', finish);
        window.addEventListener('pointercancel', cancel);
        window.addEventListener('keydown', keydown, true);
        handle.addEventListener('lostpointercapture', cancel);
    });
    root.addEventListener('keydown', event => {
        if (!event.altKey || !['ArrowUp', 'ArrowDown'].includes(event.key)) return;
        const row = event.target.closest('.composition-tree-row');
        const source = address(row);
        if (!source) return;
        const siblings = [...row.parentElement.parentElement.children]
            .map(branch => branch.querySelector(':scope > .composition-tree-row')).filter(Boolean);
        const nextRow = siblings[siblings.indexOf(row) + (event.key === 'ArrowDown' ? 1 : -1)];
        if (!nextRow) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        reorderTreeSiblings(app, source, address(nextRow), event.key === 'ArrowDown');
    }, true);
}
