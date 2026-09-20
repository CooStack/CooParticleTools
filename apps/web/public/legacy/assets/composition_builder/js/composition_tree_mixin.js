import * as THREE from "three";
import { TransformControls } from "three/addons/controls/TransformControls.js";
import { normalizeCompositionShapeNode, createCompositionId } from "./model.js";
import { translationOf, translatedPoint } from "./translation.js";
import { renderVectorInput } from "../../shared/js/vector-input.js";
import { installTreeReordering } from "./tree-reorder.js";
import { compositionMoveMask, compositionMoveSnap } from "./move-preview.js";

const escape = (value) => String(value ?? "").replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
}[c]));
const icon = (name) => `<span class="tree-icon" aria-hidden="true" style="--tree-icon: url('../../shared/icons/lucide/${name}.svg')"></span>`;
const typeLabel = (type) => ({ particle_shape: "composition", sequenced_shape: "sequenced", single: "particle", cparticle: "cparticle" }[type] || "composition");

export function installCompositionTreeMethods(App) {
    Object.assign(App.prototype, {
        getTreeTarget() {
            const card = this.getFocusedCard();
            return card && ((card.viewPath?.length ? this.getShapeNodeByPath(card, card.viewPath) : card));
        },

        initCompositionTree() {
            this.treeCollapsed = new Set();
            installTreeReordering(this);
            this.moveProxy = new THREE.Object3D();
            this.scene.add(this.moveProxy);
            this.moveControl = new TransformControls(this.camera, this.renderer.domElement);
            this.moveControl.setMode("translate");
            this.moveControl.setSize(0.8);
            this.scene.add(this.moveControl.getHelper());
            this.moveControl.addEventListener("change", () => { this.previewSceneDirty = true; });
            this.moveControl.addEventListener("mouseDown", () => {
                const target = this.getTreeTarget();
                if (!target || this.moveDraft) return;
                const card = this.getFocusedCard();
                this.moveDraft = {
                    target, before: translationOf(target), origin: this.moveProxy.position.clone(),
                    snapshot: JSON.stringify(this.state), wasPaused: this.previewPaused,
                    startedAt: performance.now(), delta: new THREE.Vector3()
                };
                this.setPreviewPaused(true, { keepTimeline: true });
                const mask = compositionMoveMask(this.previewOwners || [], this.previewLevelPaths, card.id, card.viewPath || []);
                const width = Math.max(1, Math.min(mask.length, this.renderer.capabilities.maxTextureSize));
                const height = Math.max(1, Math.ceil(mask.length / width));
                const pixels = new Uint8Array(width * height);
                for (let index = 0; index < mask.length; index++) pixels[index] = mask[index] * 255;
                const texture = new THREE.DataTexture(pixels, width, height, THREE.RedFormat, THREE.UnsignedByteType);
                texture.needsUpdate = true;
                this.compositionMoveMask.value = texture;
                this.compositionMoveOffset.value.set(0, 0, 0);
                this.controls.enabled = false;
            });
            this.moveControl.addEventListener("objectChange", () => {
                if (!this.moveDraft) return;
                const delta = this.moveProxy.position.clone().sub(this.moveDraft.origin);
                this.moveDraft.delta.copy(delta);
                this.compositionMoveOffset.value.copy(delta);
                this.previewSceneDirty = true;
            });
            this.moveControl.addEventListener("mouseUp", () => this.finishCompositionMove(false));
            this.renderer.domElement.addEventListener("pointercancel", () => this.finishCompositionMove(true));
            window.addEventListener("keydown", (event) => {
                if (this.moveControl) this.moveControl.setTranslationSnap(compositionMoveSnap(event));
                if (event.key === "Escape" && this.moveDraft) {
                    event.preventDefault();
                    this.finishCompositionMove(true);
                }
            }, true);
            window.addEventListener("keyup", event => this.moveControl.setTranslationSnap(compositionMoveSnap(event)), true);
            this.renderer.domElement.addEventListener("pointerdown", event => {
                this.moveControl.setTranslationSnap(compositionMoveSnap(event));
            }, true);
            window.addEventListener("blur", () => {
                this.finishCompositionMove(true);
                this.moveControl.setTranslationSnap(null);
            });
            const toolbar = document.getElementById("compositionTools");
            toolbar?.addEventListener("click", (event) => {
                const button = event.target.closest("[data-composition-tool]");
                if (!button) return;
                this.setCompositionTool(button.dataset.compositionTool);
            });
            this.dom.compositionLayersRoot.addEventListener("click", (event) => {
                const menuButton = event.target.closest("[data-tree-menu]");
                if (menuButton) {
                    this.showTreeMenu(menuButton);
                    return;
                }
                const button = event.target.closest("[data-tree-action]");
                if (button?.dataset.treeAction === "add-child-menu") {
                    this.showTreeChildMenu(button);
                    return;
                }
                if (button) this.handleTreeAction(button);
                this.dom.compositionLayersRoot.querySelector("[popover]")?.hidePopover();
            });
            this.dom.compositionLayersRoot.addEventListener("keydown", (event) => {
                if (event.key === "ContextMenu" || (event.shiftKey && event.key === "F10")) {
                    this.openTreeContextMenu(event);
                    return;
                }
                if (!["ArrowUp", "ArrowDown", "Home", "End"].includes(event.key)) return;
                const buttons = [...this.dom.compositionLayersRoot.querySelectorAll(
                    '[data-tree-action="project"], [data-act="select-card"], [data-tree-action="select"]'
                )];
                const index = buttons.indexOf(event.target);
                if (index < 0) return;
                event.preventDefault();
                event.stopPropagation();
                const next = event.key === "Home" ? 0 : event.key === "End" ? buttons.length - 1
                    : Math.max(0, Math.min(buttons.length - 1, index + (event.key === "ArrowDown" ? 1 : -1)));
                buttons[next]?.focus();
            });
            this.dom.compositionLayersRoot.addEventListener("contextmenu", (event) => this.openTreeContextMenu(event));
        },

        finishCompositionMove(cancel) {
            const draft = this.moveDraft;
            if (!draft) return;
            this.moveDraft = null;
            if (cancel) this.moveControl.reset();
            this.moveControl.dragging = false;
            this.moveControl.axis = null;
            this.compositionMoveOffset.value.set(0, 0, 0);
            this.compositionMoveMask.value?.dispose();
            this.compositionMoveMask.value = null;
            // reset emits objectChange; the draft is cleared before restoring/committing.
            const changed = !cancel && draft.delta.lengthSq() > 0;
            if (cancel) draft.target.translation = draft.before;
            else if (changed) {
                this.pushHistory(JSON.parse(draft.snapshot));
                draft.target.translation = translatedPoint(draft.delta, { translation: draft.before });
            }
            this.controls.enabled = true;
            this.previewSceneDirty = true;
            if (!draft.wasPaused) this.previewAnimStart += performance.now() - draft.startedAt;
            this.setPreviewPaused(draft.wasPaused);
            if (changed) this.afterStructureMutate({ rerenderProject: false, rerenderCards: true, rebuildPreview: true });
            else {
                if (this.movePreviewRebuildPending) this.rebuildPreview();
                this.syncCompositionMove();
            }
            this.movePreviewRebuildPending = false;
        },

        setCompositionTool(tool) {
            this.finishCompositionMove(true);
            this.compositionTool = tool === "move" ? "move" : "select";
            for (const button of document.querySelectorAll("#compositionTools [data-composition-tool]")) {
                button.setAttribute("aria-pressed", String(button.dataset.compositionTool === this.compositionTool));
            }
            this.syncCompositionMove();
        },

        syncCompositionMove() {
            if (!this.moveControl || this.moveDraft) return;
            const target = this.getTreeTarget();
            if (this.compositionTool !== "move" || !target || this.editorWorkspaceView === "project") {
                this.moveControl.detach();
                return;
            }
            const card = this.getFocusedCard();
            const path = card.viewPath || [];
            const position = new THREE.Vector3();
            for (let depth = 0; depth <= path.length; depth++) {
                const node = depth ? this.getShapeNodeByPath(card, path.slice(0, depth)) : card;
                const origin = translatedPoint(node.bindMode === "point" ? node.point : null, node);
                position.add(new THREE.Vector3(origin.x, origin.y, origin.z));
            }
            this.moveProxy.position.copy(position);
            this.moveControl.attach(this.moveProxy);
            this.previewSceneDirty = true;
        },

        renderTranslationFields() {
            const target = this.getTreeTarget();
            if (!target) return "";
            const offset = translationOf(target);
            return `<div class="subgroup"><div class="subgroup-title">位置偏移</div>
                ${renderVectorInput({
                    value: offset, label: "位置偏移", step: this.state.settings.paramStep,
                    attributes: { "data-card-id": this.focusedCardId },
                    axisAttributes: axis => ({ "data-composition-translation": axis })
                })}</div>`;
        },

        renderCompositionTree() {
            const renderNodes = (card, nodes, path = []) => nodes.map((node, index) => {
                const next = [...path, index];
                const key = `${card.id}:${next.join(".")}`;
                const children = node.children || [];
                const collapsed = this.treeCollapsed?.has(key);
                const selected = this.focusedCardId === card.id && JSON.stringify(card.viewPath || []) === JSON.stringify(next);
                const attrs = `data-tree-card="${escape(card.id)}" data-tree-path="${next.join(".")}"`;
                return `<div class="composition-tree-branch" role="treeitem" aria-selected="${selected}" ${children.length ? `aria-expanded="${!collapsed}"` : ""}>
                    <div class="composition-tree-row ${selected ? "selected" : ""}">
                        ${children.length ? `<button class="tree-disclosure ${collapsed ? "" : "expanded"}" data-tree-action="fold" ${attrs} aria-label="展开或折叠"><span></span></button>` : ""}
                        <button class="composition-tree-pick ${node.type === "single" || node.type === "cparticle" ? "is-particle" : "is-composition"}" data-tree-action="select" ${attrs} title="${escape(node.name)}">
                            <span class="tree-handle" aria-hidden="true">≡</span><span class="tree-node-name">${escape(node.name)}</span><span class="tree-type-badge">${typeLabel(node.type)}</span>
                        </button>
                        <div class="composition-tree-actions">
                            ${["particle_shape", "sequenced_shape"].includes(node.type) ? `<button class="iconbtn" data-tree-action="add-child-menu" ${attrs} aria-label="添加子卡片" title="添加子卡片" aria-haspopup="menu">${icon("plus")}</button>` : ""}
                            <button class="iconbtn" data-tree-action="duplicate" ${attrs} aria-label="复制节点" title="复制">⧉</button>
                            <button class="iconbtn danger" data-tree-action="delete" ${attrs} aria-label="删除节点" title="删除">🗑</button>
                        </div>
                    </div>
                    ${children.length && !collapsed ? `<div role="group" class="composition-tree-children">${renderNodes(card, children, next)}</div>` : ""}
                </div>`;
            }).join("");
            return `<section class="composition-layers-panel">
                <div class="composition-tree-heading"><span>合成</span><span class="tree-count">${this.state.cards.length}</span></div>
                <div class="composition-tree-toolbar" role="toolbar" aria-label="添加节点">
                    <button class="tree-tool" data-act="add-card" title="添加合成" aria-label="添加合成">${icon("plus")}<span>合成</span></button>
                    <button class="tree-tool" data-tree-action="add-root-particle" title="添加粒子" aria-label="添加粒子">${icon("circle-dot")}<span>粒子</span></button>
                </div>
                <div class="layer-stack" role="tree" aria-label="合成层级">
                    <button class="composition-tree-project" data-tree-action="project" title="${escape(this.state.projectName)}">
                        ${icon("waypoints")}<span>${escape(this.state.projectName)}</span><span class="tree-project-label">主合成</span>
                    </button>
                    ${this.state.cards.map((card) => {
                        const selected = this.focusedCardId === card.id && !card.viewPath?.length;
                        return `<div role="treeitem" aria-selected="${selected}" aria-expanded="${!this.treeCollapsed?.has(card.id)}">
                        <div class="composition-tree-row ${selected ? "selected" : ""} ${card.previewVisible === false ? "is-hidden" : ""}">
                            ${card.shapeChildren?.length ? `<button class="tree-disclosure ${this.treeCollapsed?.has(card.id) ? "" : "expanded"}" data-tree-action="fold-card" data-tree-card="${escape(card.id)}" aria-label="展开或折叠合成"><span></span></button>` : ""}
                            <button class="composition-tree-pick is-composition" data-act="select-card" data-card-id="${escape(card.id)}" title="${escape(card.name)}">
                                <span class="tree-handle" aria-hidden="true">≡</span><span class="tree-node-name">${escape(card.name)}</span><span class="tree-type-badge">${typeLabel(card.dataType)}</span>
                            </button>
                            ${card.previewSolo ? '<span class="tree-solo-mark" title="独显">S</span>' : ""}
                            <div class="composition-tree-actions">
                                ${["particle_shape", "sequenced_shape"].includes(card.dataType) ? `<button class="iconbtn" data-tree-action="add-child-menu" data-tree-card="${escape(card.id)}" data-tree-path="" aria-label="添加子卡片" title="添加子卡片" aria-haspopup="menu">${icon("plus")}</button>` : ""}
                                <button class="iconbtn" data-act="duplicate-card" data-card-id="${escape(card.id)}" aria-label="复制合成" title="复制">⧉</button>
                                <button class="iconbtn danger" data-act="delete-card" data-card-id="${escape(card.id)}" aria-label="删除合成" title="删除">🗑</button>
                            </div>
                        </div>
                        ${!this.treeCollapsed?.has(card.id) && card.shapeChildren?.length ? `<div role="group" class="composition-tree-children">${renderNodes(card, card.shapeChildren)}</div>` : ""}
                    </div>`; }).join("")}
                </div><div class="composition-tree-menu" popover="auto" role="menu" aria-label="节点操作"></div></section>`;
        },

        showTreeMenu(button) {
            const card = this.getCardById(button.dataset.treeCard);
            if (!card) return;
            const root = button.dataset.treeMenu === "card";
            const path = root ? [] : button.dataset.treePath.split(".").map(Number);
            const list = root ? this.state.cards : path.length === 1 ? card.shapeChildren
                : this.getShapeNodeByPath(card, path.slice(0, -1)).children;
            const index = root ? this.state.cards.indexOf(card) : path.at(-1);
            const attrs = root ? `data-card-id="${escape(card.id)}"` :
                `data-tree-card="${escape(card.id)}" data-tree-path="${path.join(".")}"`;
            const rootActions = { up: "move-card-up", down: "move-card-down", duplicate: "duplicate-card", delete: "delete-card" };
            const item = (action, label, symbol, disabled = false) => `<button role="menuitem" ${root ? `data-act="${rootActions[action]}"` : `data-tree-action="${action}"`} ${attrs} ${disabled ? "disabled" : ""}>${icon(symbol)}<span>${label}</span></button>`;
            const menu = this.dom.compositionLayersRoot.querySelector("[popover]");
            menu.innerHTML = [
                item("up", "上移", "move", index === 0),
                item("down", "下移", "move", index === list.length - 1),
                item("duplicate", "复制", "repeat"),
                item("delete", "删除", "minus"),
                root ? `<div class="tree-menu-divider"></div>
                    <button role="menuitemcheckbox" aria-checked="${card.previewVisible !== false}" data-tree-action="visibility" data-tree-card="${escape(card.id)}">${icon("circle-dot")}<span>${card.previewVisible !== false ? "隐藏合成" : "显示合成"}</span></button>
                    <button role="menuitemcheckbox" aria-checked="${card.previewSolo === true}" data-tree-action="solo" data-tree-card="${escape(card.id)}">${icon("maximize")}<span>${card.previewSolo ? "取消独显" : "独显合成"}</span></button>` : ""
            ].join("");
            const rect = button.getBoundingClientRect();
            menu.showPopover();
            menu.style.left = `${Math.max(8, Math.min(rect.right - 176, window.innerWidth - 184))}px`;
            menu.style.top = `${Math.max(8, Math.min(rect.bottom + 4, window.innerHeight - menu.offsetHeight - 8))}px`;
            menu.querySelector("button:not(:disabled)")?.focus();
        },

        openTreeContextMenu(event) {
            const row = event.target.closest(".composition-tree-row");
            const pick = row?.querySelector(".composition-tree-pick");
            if (!pick) return;
            event.preventDefault();
            const root = pick.dataset.act === "select-card";
            this.showTreeMenu({
                dataset: {
                    treeMenu: root ? "card" : "node",
                    treeCard: pick.dataset.cardId || pick.dataset.treeCard,
                    treePath: pick.dataset.treePath
                },
                getBoundingClientRect: () => row.getBoundingClientRect()
            });
        },

        showTreeChildMenu(button) {
            const card = this.getCardById(button.dataset.treeCard);
            const path = button.dataset.treePath ? button.dataset.treePath.split(".").map(Number) : [];
            const target = path.length ? this.getShapeNodeByPath(card, path) : card;
            if (!["particle_shape", "sequenced_shape"].includes(target?.type || target?.dataType)) return;
            const menu = this.dom.compositionLayersRoot.querySelector("[popover]");
            const attrs = `data-tree-card="${escape(card.id)}" data-tree-path="${path.join(".")}"`;
            menu.innerHTML = `<button role="menuitem" data-tree-action="add-shape" ${attrs}>${icon("plus")}<span>合成</span></button>
                <button role="menuitem" data-tree-action="add-particle" ${attrs}>${icon("circle-dot")}<span>粒子</span></button>`;
            menu.showPopover();
            const rect = button.getBoundingClientRect();
            menu.style.left = `${Math.max(8, Math.min(rect.left, window.innerWidth - menu.offsetWidth - 8))}px`;
            menu.style.top = `${Math.max(8, Math.min(rect.bottom + 4, window.innerHeight - menu.offsetHeight - 8))}px`;
            menu.querySelector("button")?.focus();
        },

        handleTreeAction(button) {
            this.finishCompositionMove(true);
            const action = button.dataset.treeAction;
            if (action === "add-root-particle") {
                this.addCard("single");
                return;
            }
            if (action === "project") {
                this.setEditorWorkspaceView("project");
                this.syncCompositionMove();
                return;
            }
            const card = this.getCardById(button.dataset.treeCard) || this.getFocusedCard();
            if (!card) return;
            if (action === "visibility" || action === "solo") {
                this.onCardInput({ target: {
                    dataset: { cardId: card.id, layerPreviewField: action === "solo" ? "solo" : "visible" },
                    checked: action === "solo" ? !card.previewSolo : card.previewVisible === false
                } });
                return;
            }
            const path = button.dataset.treePath ? button.dataset.treePath.split(".").map(Number) : [];
            if (action === "fold" || action === "fold-card") {
                const key = action === "fold-card" ? card.id : `${card.id}:${path.join(".")}`;
                if (this.treeCollapsed.has(key)) this.treeCollapsed.delete(key);
                else this.treeCollapsed.add(key);
                this.renderCards();
                return;
            }
            if (action === "select") {
                card.viewPath = path;
                this.selectCardById(card.id);
                this.setEditorWorkspaceView("cards");
                this.renderCards();
                this.scheduleSave();
                return;
            }
            if (action.startsWith("add-")) {
                const target = path.length ? this.getShapeNodeByPath(card, path) : card;
                const type = target?.dataType || target?.type;
                if (!target || !["particle_shape", "sequenced_shape"].includes(type)) return;
                this.pushHistory();
                const list = target === card ? card.shapeChildren : target.children;
                list.push(normalizeCompositionShapeNode({
                    name: `${action === "add-shape" ? "合成" : "粒子"} ${list.length + 1}`,
                    type: action === "add-shape" ? "particle_shape" : "single", bindMode: "point"
                }, list.length));
                card.viewPath = [...path, list.length - 1];
            } else if (path.length && ["delete", "duplicate", "up", "down"].includes(action)) {
                this.pushHistory();
                const parent = path.length > 1 ? this.getShapeNodeByPath(card, path.slice(0, -1)) : card;
                const list = parent === card ? card.shapeChildren : parent.children;
                const index = path.at(-1);
                if (action === "delete") {
                    list.splice(index, 1);
                    card.viewPath = path.slice(0, -1);
                } else if (action === "up" || action === "down") {
                    const next = index + (action === "up" ? -1 : 1);
                    if (next < 0 || next >= list.length) return;
                    [list[index], list[next]] = [list[next], list[index]];
                    card.viewPath = [...path.slice(0, -1), next];
                } else {
                    const copy = JSON.parse(JSON.stringify(list[index]));
                    const renew = (node) => {
                        node.id = createCompositionId();
                        node.children?.forEach(renew);
                    };
                    renew(copy);
                    copy.name += " 副本";
                    list.splice(index + 1, 0, copy);
                    card.viewPath = [...path.slice(0, -1), index + 1];
                }
            } else return;
            this.focusedCardId = card.id;
            this.selectedCardIds = new Set([card.id]);
            this.treeCollapsed.clear();
            this.setEditorWorkspaceView("cards");
            this.afterStructureMutate({ rerenderProject: false, rerenderCards: true, rebuildPreview: true });
        }
    });
}
