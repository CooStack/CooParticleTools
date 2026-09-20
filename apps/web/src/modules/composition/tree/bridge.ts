import { shallowRef } from 'vue';
import { createTreeController, type CompositionTreeHost, type TreeController, type TreeDomainCallbacks } from './actions.ts';
import type { TreeModel } from './model.ts';

// Each iframe has its own module instance. Publish presentation snapshots rather
// than wrapping the mutable editor and Three.js scene in deep reactive proxies.
export const compositionTreeModel = shallowRef<TreeModel>({ projectName: '', cards: [] });
export const compositionTreeController = shallowRef<TreeController | null>(null);

export function connectCompositionTree(host: CompositionTreeHost, domain: TreeDomainCallbacks): TreeController {
    const controller = createTreeController(host, domain, model => {
        if (compositionTreeController.value === controller) compositionTreeModel.value = model;
    });
    compositionTreeController.value = controller;
    controller.sync();
    return controller;
}

export function disconnectCompositionTree(controller: TreeController | null): void {
    if (compositionTreeController.value !== controller) return;
    compositionTreeController.value = null;
    compositionTreeModel.value = { projectName: '', cards: [] };
}
