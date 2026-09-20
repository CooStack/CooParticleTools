export interface MoveModifiers {
    shiftKey: boolean;
    ctrlKey: boolean;
}

export type CompositionNodePath = readonly number[];
export type CompositionLevelPaths = readonly (readonly CompositionNodePath[])[];

export function compositionMoveSnap(event: MoveModifiers): number | null {
    return event.shiftKey ? 0.01 : event.ctrlKey ? 0.1 : null;
}

export function compositionMoveMask(owners: readonly string[], levelPaths: CompositionLevelPaths | null | undefined, cardId: string, path: CompositionNodePath): Float32Array {
    const mask = new Float32Array(owners.length);
    for (let index = 0; index < owners.length; index++) {
        if (owners[index] !== cardId) continue;
        const leafPath = levelPaths?.[index]?.at(-1) || [];
        if (path.every((part, depth) => leafPath[depth] === part)) mask[index] = 1;
    }
    return mask;
}
