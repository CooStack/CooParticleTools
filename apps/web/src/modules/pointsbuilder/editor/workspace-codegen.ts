import { installUtilsGlobal } from "../../editor-host/utils-global.ts";
import { pointsWorkspaceKotlin } from "../../../services/shell/workspace-kotlin.js";
import { createBuilderTools } from "./builder.ts";
import { createKindDefs } from "./kinds.ts";
import { applyPointsBuilderInstanceOverrides, normalizePointsBuilderState, normalizePointsBuilderVariables } from "./model.ts";
import { evaluateExpressionWithMap, makeVectorProxy } from "./numeric-expressions.ts";

export function generatePointsWorkspaceKotlin(payload, target, endMode = payload?.kotlinEndMode) {
    const U = installUtilsGlobal();
    const state = normalizePointsBuilderState(payload);
    const definitions = normalizePointsBuilderVariables(state.variables);
    const variables = {
        ...definitions.scalar,
        ...Object.fromEntries(Object.entries(definitions.vector).map(([name, vector]) =>
            [name, makeVectorProxy(vector, "Vec3")]))
    };
    const num = (value) => evaluateExpressionWithMap(value, variables);
    const int = (value) => Math.max(0, Math.trunc(num(value)));
    const relExpr = (x, y, z) => `RelativeLocation(${U.fmt(num(x))}, ${U.fmt(num(y))}, ${U.fmt(num(z))})`;
    const KIND = createKindDefs({ U, num, int, relExpr, applyPointsBuilderInstanceOverrides });
    const tools = createBuilderTools({ KIND, U });
    return pointsWorkspaceKotlin(target, tools.emitKotlinParts(state, { endMode: endMode || "builder" }));
}
