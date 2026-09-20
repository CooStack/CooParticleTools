export interface TreeNodeSource {
    id: string;
    name?: string;
    type?: string;
    children?: TreeNodeSource[];
}

export interface TreeCardSource extends TreeNodeSource {
    dataType?: string;
    shapeChildren: TreeNodeSource[];
    viewPath?: number[];
    previewVisible?: boolean;
    previewSolo?: boolean;
}

export interface TreeAddress { cardId: string; path: number[] }

export interface TreeRow {
    key: string;
    address: TreeAddress;
    name: string;
    label: string;
    root: boolean;
    composition: boolean;
    selected: boolean;
    collapsed: boolean;
    visible: boolean;
    solo: boolean;
    children: TreeRow[];
}

export interface TreeModel { projectName: string; cards: TreeRow[] }

export interface TreeSource {
    state: { projectName?: string; cards: TreeCardSource[] };
    focusedCardId?: string | null;
    treeCollapsed: Set<string>;
}

export function treeAddressKey(address: TreeAddress): string {
    return address.path.length ? `${address.cardId}:${address.path.join('.')}` : address.cardId;
}

export function sameTreeSiblings(source: TreeAddress, target: TreeAddress): boolean {
    return source.path.length === target.path.length
        && (!source.path.length || source.cardId === target.cardId)
        && source.path.slice(0, -1).join('.') === target.path.slice(0, -1).join('.');
}

export function createTreeModel(source: TreeSource): TreeModel {
    const labels: Record<string, string> = {
        particle_shape: 'composition', sequenced_shape: 'sequenced', single: 'particle', cparticle: 'cparticle'
    };
    const row = (card: TreeCardSource, node: TreeNodeSource, path: number[]): TreeRow => {
        const root = path.length === 0;
        const type = (root ? card.dataType : node.type) || 'particle_shape';
        const address = { cardId: card.id, path };
        return {
            key: root ? card.id : `${card.id}:${node.id}`,
            address,
            root,
            name: node.name || '',
            label: labels[type] || 'composition',
            composition: type === 'particle_shape' || type === 'sequenced_shape',
            selected: source.focusedCardId === card.id
                && (card.viewPath || []).join('.') === path.join('.'),
            collapsed: source.treeCollapsed.has(treeAddressKey(address)),
            visible: !root || card.previewVisible !== false,
            solo: root && card.previewSolo === true,
            children: (root ? card.shapeChildren : node.children || [])
                .map((child, index) => row(card, child, [...path, index]))
        };
    };
    return { projectName: source.state.projectName || '', cards: source.state.cards.map(card => row(card, card, [])) };
}

export function treeSiblings(model: TreeModel, address: TreeAddress): TreeRow[] {
    if (!address.path.length) return model.cards;
    let children = model.cards.find(card => card.address.cardId === address.cardId)?.children || [];
    for (const index of address.path.slice(0, -1)) children = children[index]?.children || [];
    return children;
}

export function visibleTreeRows(model: TreeModel): TreeRow[] {
    const flatten = (rows: TreeRow[]): TreeRow[] => rows.flatMap(row => [
        row, ...(row.collapsed ? [] : flatten(row.children))
    ]);
    return flatten(model.cards);
}
