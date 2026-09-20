import { Matrix3, Vector3 } from "three";

// Keep an immutable drag-start snapshot: pointer updates are absolute, not cumulative.
export function createDirectCardTransform(node, { mode, offsetKinds, pointGroups }) {
    if (!node?.params) return null;
    const initial = structuredClone(node.params);
    const kind = node.kind;
    const points = [];
    const vectors = [];
    let nextKind = kind;
    let translationOnly = false;
    const add = (object, prefix, target = points) => target.push({ object, keys: ["x", "y", "z"].map((axis) => prefix + axis) });
    if (["add_bezier_curve_multi", "add_bezier_circle_preset"].includes(kind)) {
        if (!initial.nodes?.length) return null;
        for (const item of initial.nodes) {
            add(item, "");
            add(item, "sh", vectors);
            add(item, "eh", vectors);
        }
    } else if (kind === "add_bezier_4" || kind === "add_bezier_curve") {
        if (kind === "add_bezier_curve") {
            Object.assign(initial, { sx: 0, sy: 0, sz: 0 });
            nextKind = "add_bezier_4";
        }
        add(initial, "s");
        add(initial, "e");
        add(initial, "sh", vectors);
        add(initial, "eh", vectors);
    } else if (pointGroups[kind]) {
        for (const keys of pointGroups[kind]) points.push({ object: initial, keys });
    } else if (offsetKinds.has(kind) || kind === "add_builder" || kind === "add_dotted_line" || kind === "effect_ring") {
        if (mode !== "translate") return null;
        translationOnly = true;
        if (kind === "effect_ring") points.push({ object: initial, keys: ["offsetX", "offsetY", "offsetZ"] });
        else add(initial, "o");
    } else if (kind === "apply_bezier_distribution" && mode === "translate" && initial.nodes?.length) {
        translationOnly = true;
        for (const item of initial.nodes) add(item, "");
    } else return null;

    const numeric = (value) => value === undefined || (typeof value === "number" && Number.isFinite(value))
        || (typeof value === "string" && value.trim() !== "" && Number.isFinite(Number(value)));
    if ([...points, ...vectors].some(({ object, keys }) => keys.some((key) => !numeric(object[key])))) return null;

    return {
        translationOnly,
        apply(matrix) {
            const next = structuredClone(initial);
            const linear = new Matrix3().setFromMatrix4(matrix);
            for (const [rows, direction] of [[points, false], [vectors, true]]) {
                for (const { object, keys } of rows) {
                    const point = new Vector3(...keys.map((key) => Number(object[key] ?? 0)));
                    if (direction) point.applyMatrix3(linear);
                    else point.applyMatrix4(matrix);
                    const target = object === initial ? next : next.nodes[initial.nodes.indexOf(object)];
                    keys.forEach((key, index) => { target[key] = point.getComponent(index); });
                }
            }
            node.kind = nextKind;
            Object.assign(node.params, next);
        }
    };
}
