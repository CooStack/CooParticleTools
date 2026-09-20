import { sameTreeSiblings, type TreeAddress, type TreeCardSource, type TreeNodeSource } from '../tree/model.ts';

export interface TreeReorderHost {
    state: { cards: TreeCardSource[] };
    treeCollapsed: Set<string>;
    getCardById(id: string): TreeCardSource | null | undefined;
    getShapeNodeByPath(card: TreeCardSource, path: number[]): TreeNodeSource | null | undefined;
    pushHistory(): void;
    afterStructureMutate(options: { rerenderProject: boolean; rerenderCards: boolean; rebuildPreview: boolean }): void;
}

function pathForNode(nodes: TreeNodeSource[], target: TreeNodeSource, prefix: number[] = []): number[] | null {
    for (let index = 0; index < nodes.length; index++) {
        const path = [...prefix, index];
        if (nodes[index] === target) return path;
        const nested = pathForNode(nodes[index].children || [], target, path);
        if (nested) return nested;
    }
    return null;
}

// Reorder siblings only: moving between parents changes binding/animation semantics.
export function reorderTreeSiblings(app: TreeReorderHost, source: TreeAddress, destination: TreeAddress, after = false): boolean {
    if (!sameTreeSiblings(source, destination)) return false;
    const card = app.getCardById(source.cardId);
    if (!card) return false;
    const parent = source.path.length > 1 ? app.getShapeNodeByPath(card, source.path.slice(0, -1)) : null;
    const from = source.path.length ? source.path[source.path.length - 1] : app.state.cards.indexOf(card);
    const target = destination.path.length ? destination.path[destination.path.length - 1]
        : app.state.cards.findIndex(item => item.id === destination.cardId);
    const selectedNode = card.viewPath?.length ? app.getShapeNodeByPath(card, card.viewPath) : null;
    const reorder = <T extends TreeNodeSource>(list: T[] | undefined): boolean => {
        if (!list || !Number.isInteger(from) || !Number.isInteger(target)
            || from < 0 || target < 0 || from >= list.length || target >= list.length) return false;
        let to = target + Number(after);
        if (from < to) to--;
        if (to === from) return false;
        app.pushHistory();
        list.splice(to, 0, list.splice(from, 1)[0]);
        return true;
    };
    const changed = source.path.length
        ? reorder(source.path.length > 1 ? parent?.children : card.shapeChildren)
        : reorder(app.state.cards);
    if (!changed) return false;
    if (selectedNode) card.viewPath = pathForNode(card.shapeChildren, selectedNode) || [];
    app.treeCollapsed.clear();
    app.afterStructureMutate({ rerenderProject: false, rerenderCards: true, rebuildPreview: true });
    return true;
}
