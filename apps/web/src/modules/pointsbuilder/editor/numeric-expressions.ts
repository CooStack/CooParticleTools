export function transpileKotlinThisQualifierToJs(raw) {
    return String(raw || "").replace(/this@[A-Za-z_][A-Za-z0-9_]*\./g, "");
}

export function stripNumericSuffix(raw) {
    return transpileKotlinThisQualifierToJs(String(raw || "")).replace(/(\d+(?:\.\d+)?(?:[eE][+\-]?\d+)?)[fFdDlL]\b/g, "$1");
}

export function isNumericLiteral(raw) {
    return /^[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][+\-]?\d+)?$/.test(String(raw || "").trim());
}

export function isIdentifier(raw) {
    return /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(String(raw || "").trim());
}

export function makeVectorProxy(vec, typeName = "") {
    const x = Number.isFinite(Number(vec?.x)) ? Number(vec.x) : 0;
    const y = Number.isFinite(Number(vec?.y)) ? Number(vec.y) : 0;
    const z = Number.isFinite(Number(vec?.z)) ? Number(vec.z) : 0;
    const out: { x: number; y: number; z: number; asRelative?: () => { x: number; y: number; z: number } } = { x, y, z };
    if (String(typeName || "").trim() === "Vec3") {
        out.asRelative = () => ({ x, y, z });
    }
    return Object.freeze(out);
}

export function evaluateExpressionWithMap(rawExpr, vars = {}) {
    const expr = stripNumericSuffix(String(rawExpr || "").trim());
    if (!expr) return 0;
    if (isNumericLiteral(expr)) {
        const n = Number(expr);
        return Number.isFinite(n) ? n : 0;
    }
    const keys = Object.keys(vars || {}).filter((k) => k !== "PI" && isIdentifier(k));
    const values = keys.map((k) => vars[k]);
    try {
        const fn = new Function(...keys, "PI", "Math", `return (${expr});`);
        const out = fn(...values, Math.PI, Math);
        return Number.isFinite(Number(out)) ? Number(out) : 0;
    } catch {
        return 0;
    }
}
