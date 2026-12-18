import * as THREE from "three";
import { TransformControls } from "three/addons/controls/TransformControls.js";
import { normalizeCompositionShapeNode, createCompositionId } from "./model.ts";
import { translationOf, translatedPoint } from "./translation.ts";
import { renderVectorInput } from "../../controls/vector-input.ts";
import { connectCompositionTree } from "../tree/bridge.ts";
import { compositionMoveMask, compositionMoveSnap } from "./move-preview.ts";

export function installCompositionTreeMethods(App) {
    Object.assign(App.prototype, {
        getTreeTarget() {
            const card = this.getFocusedCard();
            return card && ((card.viewPath?.length ? this.getShapeNodeByPath(card, card.viewPath) : card));
        },

        initCompositionTree() {
            this.treeCollapsed = new Set();
            this.compositionTreeController = connectCompositionTree(this, {
                createNode: normalizeCompositionShapeNode,
                createId: createCompositionId,
                setPreview: (cardId, field, checked) => this.onCardInput({
                    target: { dataset: { cardId, layerPreviewField: field }, checked }
                })
            });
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
            if (this.compositionTool !== "move" || !target || this.editorWorkspaceView !== undefined && this.editorWorkspaceView !== "cards") {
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

        syncCompositionTree() {
            this.compositionTreeController?.sync();
        }
    });
}
