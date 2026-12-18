import * as THREE from "three";
import { TransformControls } from "three/addons/controls/TransformControls.js";

export function createTransformGizmo({ scene, camera, renderer, canvas = renderer.domElement, orbit, onStart, onChange, onEnd, onCancel }) {
    const pivot = new THREE.Object3D();
    const control = new TransformControls(camera, canvas);
    const helper = control.getHelper();
    scene.add(pivot, helper);
    control.setSize(0.85);
    let session = null;
    let start = new THREE.Matrix4();
    let mode = "translate";
    let suppressUntil = 0;
    let orbitEnabled = true;
    let cancelling = false;

    function finish(cancelled = false) {
        if (!session) return;
        const previous = session;
        session = null;
        orbit.enabled = orbitEnabled;
        suppressUntil = performance.now() + 120;
        if (cancelled) onCancel?.(previous);
        else onEnd(previous);
    }
    control.addEventListener("mouseDown", () => {
        session = onStart();
        pivot.updateMatrix();
        start.copy(pivot.matrix).invert();
        orbit.enabled = false;
    });
    control.addEventListener("objectChange", () => {
        if (!session || cancelling || !onChange) return;
        pivot.updateMatrix();
        const delta = pivot.matrix.clone().multiply(start);
        onChange(session, delta, mode);
    });
    control.addEventListener("mouseUp", () => finish());
    const capture = (event) => {
        if (!control.object || !control.enabled) return;
        if (event.type === "pointerdown") {
            const rect = canvas.getBoundingClientRect();
            control.pointerHover({
                x: (event.clientX - rect.left) / rect.width * 2 - 1,
                y: -(event.clientY - rect.top) / rect.height * 2 + 1,
                button: event.button
            });
        }
        if (control.dragging || (event.button === 0 && control.axis)) {
            event.__pbGizmo = true;
            if (event.type === "pointerdown") {
                orbitEnabled = orbit.enabled;
                orbit.enabled = false;
            }
        }
    };
    for (const type of ["pointerdown", "pointermove", "pointerup"]) canvas.addEventListener(type, capture, true);
    function cancel() {
        if (!session) return false;
        cancelling = true;
        control.reset();
        cancelling = false;
        control.dragging = false;
        finish(true);
        return true;
    }
    const blur = () => cancel();
    window.addEventListener("blur", blur);
    canvas.addEventListener("pointercancel", blur);
    return {
        control,
        pivot,
        helper,
        get mode() { return mode; },
        get dragging() { return !!session; },
        blocks(event) { return !!(event?.__pbGizmo || session || performance.now() < suppressUntil); },
        cancel,
        setMode(next) {
            cancel();
            mode = next;
            control.setMode(next);
            control.setSpace(next === "scale" ? "local" : "world");
        },
        sync(position, snap = {}) {
            if (session) return;
            if (!position) {
                control.detach();
                return;
            }
            pivot.position.copy(position);
            pivot.quaternion.identity();
            pivot.scale.set(1, 1, 1);
            pivot.updateMatrixWorld(true);
            if (control.object !== pivot) control.attach(pivot);
            control.setTranslationSnap(snap.translation || null);
            control.setRotationSnap(snap.rotation || null);
            control.setScaleSnap(snap.scale || null);
        },
        dispose() {
            cancel();
            for (const type of ["pointerdown", "pointermove", "pointerup"]) canvas.removeEventListener(type, capture, true);
            window.removeEventListener("blur", blur);
            canvas.removeEventListener("pointercancel", blur);
            control.dispose();
            scene.remove(pivot, helper);
        }
    };
}
