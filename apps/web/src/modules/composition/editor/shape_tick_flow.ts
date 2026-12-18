import { compileTickActions, readTickVector, type TickAction, type TickVariable } from "../../tick-actions.ts";
import { compileTickExpression } from "../../tick-expression.ts";

type ShapeScope = { maxShapeDepth?: number; allowOrder?: boolean; sequencedDepths?: number[] };

export function shapeTickScopeVariables(scope: ShapeScope): TickVariable[] {
    const builtin = (name: string, type: string): TickVariable => ({ name, type, mutable: false, scope: "builtin" });
    const variables = [builtin("rel", "RelativeLocation")];
    if (scope.allowOrder) variables.push(builtin("order", "Int"));
    for (let depth = 1; depth <= (scope.maxShapeDepth || 0); depth++) {
        variables.push(builtin(`shapeRel${depth}`, "RelativeLocation"));
        if (scope.sequencedDepths?.includes(depth)) variables.push(builtin(`shapeOrder${depth}`, "Int"));
    }
    return variables;
}

export function shapeTickVariables(project: { globalVars?: TickVariable[]; globalConsts?: TickVariable[] }, scope: ShapeScope) {
    return [
        ...shapeTickScopeVariables(scope),
        ...(project.globalVars || []).map(symbol => ({ ...symbol, mutable: false })),
        ...(project.globalConsts || []).map(symbol => ({ ...symbol, mutable: false }))
    ];
}

export function compileShapeTickActions(actions: unknown, project: Parameters<typeof shapeTickVariables>[0], scope: ShapeScope) {
    return compileTickActions(actions, shapeTickVariables(project, scope), false, true);
}

export function migrateShapeDisplayActions(raw: unknown, symbols: TickVariable[]): Partial<TickAction>[] {
    if (!Array.isArray(raw)) return [];
    const scope = new Map(symbols.map(symbol => [symbol.name, symbol.type]));
    const results: Partial<TickAction>[] = [];
    for (const item of raw) {
        if (!["rotateToPoint", "rotateAsAxis", "rotateToWithAngle"].includes(item?.type)) return [];
        const kind = item.type === "rotateAsAxis" ? "composeRotate"
            : item.type === "rotateToPoint" ? "composeFace" : "composeFaceSpin";
        const amount = kind === "composeRotate"
            ? (item.angleUnit === "rad" ? item.angleValue : item.angleValue * (Math.PI / 180))
            : (item.angleUnit === "rad" ? item.angleValue * 180 / Math.PI : item.angleValue);
        const expressions: Record<string, string> = {};
        let operand: string | undefined;
        let vector: TickAction["vector"] | undefined;
        if (kind !== "composeRotate") {
            const value = String(item.toExpr || item.toPreset || "RelativeLocation.yAxis()").trim();
            const name = value.replace(/\.asRelative\(\)$/, "");
            const axis = /^RelativeLocation\.([xyz])Axis\(\)$/.exec(value)?.[1];
            const numericVector = /^(?:RelativeLocation|Vec3d?|Vector3f)\(\s*[-+0-9.eEfF]+\s*,\s*[-+0-9.eEfF]+\s*,\s*[-+0-9.eEfF]+\s*\)(?:\.asRelative\(\))?$/.test(value);
            if (["RelativeLocation", "Vec3", "Vector3f"].includes(scope.get(name) || "")) operand = name;
            else if (axis) vector = { x: Number(axis === "x"), y: Number(axis === "y"), z: Number(axis === "z") };
            else if (numericVector) vector = readTickVector(value);
            else {
                try { compileTickExpression(value, scope, "RelativeLocation"); }
                catch { return []; }
                expressions.value = value;
            }
            if (vector && !Object.values(vector).some(Boolean)) return [];
        }
        if (kind !== "composeFace" && item.angleMode === "expr") {
            const angle = kind === "composeRotate" ? (item.angleExpr || "0.0")
                : `(${item.angleExpr || "0.0"}) * 180.0 / PI`;
            try { compileTickExpression(angle, scope, "Double"); }
            catch { return []; }
            expressions.angle = angle;
        }
        results.push({ kind, amount, vector, operand, expressions, ...(kind === "composeRotate" ? { angleUnit: "rad" } : {}) });
    }
    return results;
}
