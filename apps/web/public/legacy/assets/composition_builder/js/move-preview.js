export function compositionMoveSnap(event) {
    return event.shiftKey ? 0.01 : event.ctrlKey ? 0.1 : null;
}

export function compositionMoveMask(owners, levelPaths, cardId, path) {
    const mask = new Float32Array(owners.length);
    for (let index = 0; index < owners.length; index++) {
        if (owners[index] !== cardId) continue;
        const leafPath = levelPaths?.[index]?.at(-1) || [];
        if (path.every((part, depth) => leafPath[depth] === part)) mask[index] = 1;
    }
    return mask;
}
