export const BUILDER_INSTANCE_RENAME_STORAGE_KEY = "pb_instance_registry_renames_v1";

function cloneJson(value) {
    if (value === undefined) return undefined;
    return JSON.parse(JSON.stringify(value));
}

function normalizeInstanceId(value) {
    const id = String(value || "").trim();
    return /^[A-Za-z_][A-Za-z0-9_]*$/.test(id) ? id : "";
}

function getBuilderStateRoot(builderState) {
    return builderState?.state && typeof builderState.state === "object"
        ? builderState.state
        : builderState;
}

function getBuilderSnapshots(builderState) {
    const root = getBuilderStateRoot(builderState);
    return root?.builderSnapshots && typeof root.builderSnapshots === "object" && !Array.isArray(root.builderSnapshots)
        ? root.builderSnapshots
        : null;
}

function getBuilderPresetMappings(builderState) {
    const root = getBuilderStateRoot(builderState);
    return root?.builderPresetMappings && typeof root.builderPresetMappings === "object" && !Array.isArray(root.builderPresetMappings)
        ? root.builderPresetMappings
        : null;
}

function visitBuilderNodes(nodes, visitor) {
    for (const node of Array.isArray(nodes) ? nodes : []) {
        if (!node || typeof node !== "object") continue;
        visitor(node);
        visitBuilderNodes(node.children, visitor);
    }
}

function collectBuilderReferenceCounts(builderState) {
    const root = getBuilderStateRoot(builderState);
    const snapshots = getBuilderSnapshots(builderState) || {};
    const counts = new Map();
    const add = (value) => {
        const id = String(value || "").trim();
        if (id) counts.set(id, (counts.get(id) || 0) + 1);
    };
    const visit = (nodes) => visitBuilderNodes(nodes, (node) => {
        if (node.kind === "builder_reference") add(node.params?.snapshotId);
        if (node.kind === "effect_ring") {
            for (const id of Array.isArray(node.params?.snapshotIds) ? node.params.snapshotIds : []) add(id);
        }
        add(node.instanceEdit?.snapshotId);
    });
    visit(root?.root?.children);
    for (const snapshot of Object.values(snapshots)) visit(snapshot?.children);
    return counts;
}

function normalizeOwner(owner = {}) {
    return {
        ownerId: String(owner.ownerId || "").trim(),
        ownerName: String(owner.ownerName || "PointsBuilder").trim() || "PointsBuilder",
        target: String(owner.target || "root").trim() || "root",
        targetLabel: String(owner.targetLabel || "根 Builder").trim() || "根 Builder"
    };
}

export function collectBuilderInstanceRegistry(builderState, owner = {}) {
    const snapshots = getBuilderSnapshots(builderState) || {};
    const counts = collectBuilderReferenceCounts(builderState);
    const ownerInfo = normalizeOwner(owner);
    const ids = new Set([...Object.keys(snapshots), ...counts.keys()]);
    return [...ids].sort((a, b) => a.localeCompare(b)).map((id) => {
        const snapshot = snapshots[id] || null;
        const registered = !!snapshot;
        return {
            id,
            name: String(snapshot?.name || id).trim() || id,
            registered,
            snapshot: snapshot ? cloneJson(snapshot) : null,
            referenceCount: counts.get(id) || 0,
            owners: registered ? [ownerInfo] : [],
            references: counts.has(id) ? [{ ...ownerInfo, count: counts.get(id) || 0 }] : []
        };
    });
}

function visitCompositionBuilderStates(compositionState, visitor) {
    const cards = Array.isArray(compositionState?.cards) ? compositionState.cards : [];
    cards.forEach((card, cardIndex) => {
        const ownerId = String(card?.id || `card${cardIndex + 1}`);
        const ownerName = String(card?.name || `卡片 ${cardIndex + 1}`);
        if (card?.builderState) {
            visitor(card.builderState, { ownerId, ownerName, target: "root", targetLabel: "根 Builder" });
        }
        if (card?.shapeBuilderState) {
            visitor(card.shapeBuilderState, { ownerId, ownerName, target: "shape", targetLabel: "Shape Builder" });
        }
        const walkShape = (node, path) => {
            if (!node || typeof node !== "object") return;
            if (node.builderState) {
                const target = `tree_node:${JSON.stringify(path)}`;
                visitor(node.builderState, {
                    ownerId,
                    ownerName,
                    target,
                    targetLabel: `形状节点 ${path.map((index) => index + 1).join(".")}`
                });
            }
            (Array.isArray(node.children) ? node.children : []).forEach((child, index) => walkShape(child, path.concat(index)));
        };
        (Array.isArray(card?.shapeChildren) ? card.shapeChildren : []).forEach((node, index) => walkShape(node, [index]));
    });
}

export function collectCompositionBuilderInstanceRegistry(compositionState) {
    const merged = new Map();
    visitCompositionBuilderStates(compositionState, (builderState, owner) => {
        for (const entry of collectBuilderInstanceRegistry(builderState, owner)) {
            let target = merged.get(entry.id);
            if (!target) {
                target = {
                    id: entry.id,
                    name: entry.name,
                    registered: false,
                    snapshot: null,
                    referenceCount: 0,
                    owners: [],
                    references: []
                };
                merged.set(entry.id, target);
            }
            target.registered ||= entry.registered;
            if (entry.registered && (!target.name || target.name === target.id)) target.name = entry.name;
            if (!target.snapshot && entry.snapshot) target.snapshot = cloneJson(entry.snapshot);
            target.referenceCount += entry.referenceCount;
            target.owners.push(...entry.owners);
            target.references.push(...entry.references);
        }
    });
    return [...merged.values()]
        .filter((entry) => entry.registered)
        .sort((a, b) => a.id.localeCompare(b.id));
}

export function syncRegisteredBuilderSnapshotsFromRegistry(builderState, registryEntries = [], options = {}) {
    const root = getBuilderStateRoot(builderState);
    if (!root || typeof root !== "object") return { changed: false, syncedIds: [] };
    if (!root.builderSnapshots || typeof root.builderSnapshots !== "object" || Array.isArray(root.builderSnapshots)) {
        root.builderSnapshots = {};
    }
    const snapshots = root.builderSnapshots;
    const registry = new Map();
    for (const entry of Array.isArray(registryEntries) ? registryEntries : []) {
        const id = normalizeInstanceId(entry?.id);
        if (!id || entry?.registered === false || !entry?.snapshot || typeof entry.snapshot !== "object") continue;
        if (!registry.has(id)) registry.set(id, cloneJson(entry.snapshot));
    }

    const pending = [];
    const queued = new Set();
    const enqueue = (value) => {
        const id = normalizeInstanceId(value);
        if (!id || queued.has(id)) return;
        queued.add(id);
        pending.push(id);
    };
    const collectReferences = (nodes) => visitBuilderNodes(nodes, (node) => {
        if (node.kind === "builder_reference") {
            const mode = String(node.params?.instanceBindingMode || "registered");
            if (mode === "registered") enqueue(node.params?.snapshotId);
        }
        if (node.kind === "effect_ring") {
            for (const id of Array.isArray(node.params?.snapshotIds) ? node.params.snapshotIds : []) enqueue(id);
        }
    });
    collectReferences(root.root?.children);
    for (const snapshot of Object.values(snapshots)) collectReferences(snapshot?.children);

    let changed = false;
    const syncedIds = [];
    while (pending.length) {
        const id = pending.shift();
        const registered = registry.get(id);
        if (!registered) {
            collectReferences(snapshots[id]?.children);
            continue;
        }
        registered.id = id;
        registered.children = Array.isArray(registered.children) ? registered.children : [];
        if (typeof options.normalizeChildren === "function") options.normalizeChildren(registered.children);
        if (JSON.stringify(snapshots[id] || null) !== JSON.stringify(registered)) {
            snapshots[id] = registered;
            changed = true;
            syncedIds.push(id);
        }
        collectReferences(registered.children);
    }
    return { changed, syncedIds };
}

function rewriteBuilderReferences(builderState, fromId, toId) {
    const root = getBuilderStateRoot(builderState);
    const snapshots = getBuilderSnapshots(builderState) || {};
    let rewrittenReferences = 0;
    const rewrite = (nodes) => visitBuilderNodes(nodes, (node) => {
        if (node.kind === "builder_reference" && String(node.params?.snapshotId || "") === fromId) {
            node.params.snapshotId = toId;
            rewrittenReferences += 1;
        }
        if (node.kind === "effect_ring" && Array.isArray(node.params?.snapshotIds)) {
            node.params.snapshotIds = node.params.snapshotIds.map((id) => {
                if (String(id || "") !== fromId) return id;
                rewrittenReferences += 1;
                return toId;
            });
        }
        if (String(node.instanceEdit?.snapshotId || "") === fromId) {
            node.instanceEdit.snapshotId = toId;
            rewrittenReferences += 1;
        }
    });
    rewrite(root?.root?.children);
    for (const snapshot of Object.values(snapshots)) rewrite(snapshot?.children);
    return rewrittenReferences;
}

export function renameBuilderInstanceIdInState(builderState, fromValue, toValue) {
    const fromId = normalizeInstanceId(fromValue);
    const toId = normalizeInstanceId(toValue);
    if (!fromId || !toId || fromId === toId) {
        return { changed: false, conflict: false, renamedSnapshot: false, rewrittenReferences: 0 };
    }
    const snapshots = getBuilderSnapshots(builderState);
    if (snapshots?.[fromId] && snapshots[toId]) {
        return { changed: false, conflict: true, renamedSnapshot: false, rewrittenReferences: 0 };
    }
    let renamedSnapshot = false;
    if (snapshots?.[fromId]) {
        const snapshot = snapshots[fromId];
        delete snapshots[fromId];
        snapshot.id = toId;
        snapshot.updatedAt = Date.now();
        snapshots[toId] = snapshot;
        renamedSnapshot = true;
    }
    const rewrittenReferences = rewriteBuilderReferences(builderState, fromId, toId);
    const mappings = getBuilderPresetMappings(builderState);
    if (mappings) {
        for (const presetId of Object.keys(mappings)) {
            if (String(mappings[presetId] || "") === fromId) mappings[presetId] = toId;
        }
    }
    return {
        changed: renamedSnapshot || rewrittenReferences > 0,
        conflict: false,
        renamedSnapshot,
        rewrittenReferences
    };
}

export function applyBuilderInstanceRenamesToCompositionState(compositionState, renames = []) {
    const applied = [];
    const conflicts = [];
    let changed = false;
    for (const raw of Array.isArray(renames) ? renames : []) {
        const from = normalizeInstanceId(raw?.from);
        const to = normalizeInstanceId(raw?.to);
        if (!from || !to || from === to) continue;
        const registry = collectCompositionBuilderInstanceRegistry(compositionState);
        if (registry.some((entry) => entry.id === to)) {
            conflicts.push({ from, to });
            continue;
        }
        let renameChanged = false;
        visitCompositionBuilderStates(compositionState, (builderState) => {
            const result = renameBuilderInstanceIdInState(builderState, from, to);
            renameChanged ||= result.changed;
        });
        if (renameChanged) {
            changed = true;
            applied.push({ from, to });
        }
    }
    return { changed, applied, conflicts };
}
