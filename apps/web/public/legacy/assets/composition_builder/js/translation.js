export function translationOf(target) {
    return Object.fromEntries(["x", "y", "z"].map((axis) => {
        const value = Number(target?.translation?.[axis]);
        return [axis, Number.isFinite(value) ? value : 0];
    }));
}

export function translatedPoint(point, target) {
    const offset = translationOf(target);
    return Object.fromEntries(["x", "y", "z"].map((axis) => [
        axis, (Number(point?.[axis]) || 0) + offset[axis]
    ]));
}

export function translatedBuilderExpression(expression, target) {
    const offset = translationOf(target);
    if (!Object.values(offset).some(Boolean)) return expression;
    const literal = (n) => Number.isInteger(n) ? `${n}.0` : String(n);
    return `${expression}\n    .pointsOnEach { it.add(RelativeLocation(${["x", "y", "z"].map((axis) => literal(offset[axis])).join(", ")})) }`;
}
