import { reorderTreeSiblings, type TreeReorderHost } from '../editor/tree-reorder.ts';
import { createTreeModel, treeAddressKey, type TreeAddress, type TreeCardSource, type TreeModel, type TreeNodeSource } from './model.ts';

export type TreeAction =
    | { type: 'project' | 'add-root-shape' | 'add-root-particle' }
    | { type: 'select'; address: TreeAddress; append?: boolean; range?: boolean }
    | { type: 'fold' | 'duplicate' | 'delete' | 'up' | 'down' | 'visibility' | 'solo' | 'add-shape' | 'add-particle'; address: TreeAddress };

export interface CompositionTreeHost extends TreeReorderHost {
    state: { projectName?: string; cards: TreeCardSource[] };
    focusedCardId: string | null;
    selectedCardIds: Set<string>;
    finishCompositionMove(cancel: boolean): void;
    syncCompositionMove(): void;
    addCard(type?: string): void;
    selectCardById(id: string, append?: boolean, range?: boolean): void;
    setEditorWorkspaceView(view: 'cards' | 'project'): void;
    renderCards(): void;
    scheduleSave(): void;
    deleteCardById(id: string): void;
    duplicateCardById(id: string): void;
    moveCard(id: string, direction: number): void;
    askThemeConfirm(options: { title: string; message: string; okText: string; cancelText: string; danger: boolean }): Promise<boolean>;
}

export interface TreeDomainCallbacks {
    createNode(value: { name: string; type: string; bindMode: string }, index: number): TreeNodeSource;
    createId(): string;
    setPreview(id: string, field: 'visible' | 'solo', checked: boolean): void;
}

export interface TreeController {
    sync(): void;
    dispatch(action: TreeAction): Promise<void>;
    reorder(source: TreeAddress, target: TreeAddress, after: boolean): boolean;
}

export function createTreeController(
    host: CompositionTreeHost,
    domain: TreeDomainCallbacks,
    publish: (model: TreeModel) => void
): TreeController {
    const sync = () => publish(createTreeModel(host));
    const changed = () => host.afterStructureMutate({ rerenderProject: false, rerenderCards: true, rebuildPreview: true });
    async function dispatch(action: TreeAction): Promise<void> {
        host.finishCompositionMove(true);
        if (action.type === 'project') {
            host.setEditorWorkspaceView('project');
            host.syncCompositionMove();
            return;
        }
        if (action.type === 'add-root-shape' || action.type === 'add-root-particle') {
            host.addCard(action.type === 'add-root-particle' ? 'single' : 'particle_shape');
            return;
        }
        if (!('address' in action)) return;
        const { cardId, path } = action.address;
        const card = host.getCardById(cardId);
        if (!card) return;
        const target = path.length ? host.getShapeNodeByPath(card, path) : card;
        if (!target) return;
        if (action.type === 'fold') {
            const key = treeAddressKey(action.address);
            if (host.treeCollapsed.has(key)) host.treeCollapsed.delete(key);
            else host.treeCollapsed.add(key);
            host.renderCards();
            return;
        }
        if (action.type === 'select') {
            card.viewPath = [...path];
            host.selectCardById(card.id, !path.length && action.append, !path.length && action.range);
            host.setEditorWorkspaceView('cards');
            host.renderCards();
            if (path.length) host.scheduleSave();
            return;
        }
        if (action.type === 'visibility' || action.type === 'solo') {
            if (path.length) return;
            domain.setPreview(card.id, action.type === 'solo' ? 'solo' : 'visible',
                action.type === 'solo' ? !card.previewSolo : card.previewVisible === false);
            return;
        }
        if (!path.length && ['duplicate', 'delete', 'up', 'down'].includes(action.type)) {
            if (action.type === 'delete') {
                const cardName = String(card.name || '该卡片').trim() || '该卡片';
                const accepted = await host.askThemeConfirm({
                    title: '删除卡片', message: `确定删除“${cardName}”吗？此操作可通过撤销恢复。`,
                    okText: '删除', cancelText: '取消', danger: true
                });
                if (!accepted || !host.getCardById(card.id)) return;
                // Deletion records history at mutation time, after confirmation.
                host.deleteCardById(card.id);
            } else {
                host.pushHistory();
                if (action.type === 'duplicate') host.duplicateCardById(card.id);
                else host.moveCard(card.id, action.type === 'up' ? -1 : 1);
            }
            changed();
            return;
        }
        if (action.type === 'add-shape' || action.type === 'add-particle') {
            if (!['particle_shape', 'sequenced_shape'].includes((path.length ? target.type : card.dataType) || '')) return;
            const list = path.length ? target.children : card.shapeChildren;
            if (!list) return;
            host.pushHistory();
            list.push(domain.createNode({
                name: `${action.type === 'add-shape' ? '合成' : '粒子'} ${list.length + 1}`,
                type: action.type === 'add-shape' ? 'particle_shape' : 'single', bindMode: 'point'
            }, list.length));
            card.viewPath = [...path, list.length - 1];
        } else if (path.length) {
            const parent = path.length > 1 ? host.getShapeNodeByPath(card, path.slice(0, -1)) : null;
            const list = path.length > 1 ? parent?.children : card.shapeChildren;
            const index = path[path.length - 1];
            if (!list || !Number.isInteger(index) || !list[index]) return;
            if (action.type === 'up' || action.type === 'down') {
                const next = index + (action.type === 'up' ? -1 : 1);
                if (next < 0 || next >= list.length) return;
                host.pushHistory();
                [list[index], list[next]] = [list[next], list[index]];
                card.viewPath = [...path.slice(0, -1), next];
            } else if (action.type === 'delete') {
                host.pushHistory();
                list.splice(index, 1);
                card.viewPath = path.slice(0, -1);
            } else if (action.type === 'duplicate') {
                host.pushHistory();
                const copy: TreeNodeSource = JSON.parse(JSON.stringify(list[index]));
                const renew = (node: TreeNodeSource): void => {
                    node.id = domain.createId();
                    node.children?.forEach(renew);
                };
                renew(copy);
                copy.name = `${copy.name || ''} 副本`;
                list.splice(index + 1, 0, copy);
                card.viewPath = [...path.slice(0, -1), index + 1];
            } else return;
        } else return;
        host.focusedCardId = card.id;
        host.selectedCardIds = new Set([card.id]);
        host.treeCollapsed.clear();
        host.setEditorWorkspaceView('cards');
        changed();
    }
    return {
        sync,
        async dispatch(action) { await dispatch(action); sync(); },
        reorder(source, target, after) {
            const changed = reorderTreeSiblings(host, source, target, after);
            if (changed) sync();
            return changed;
        }
    };
}
