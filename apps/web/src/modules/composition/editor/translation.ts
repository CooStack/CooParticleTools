type Axis = "x" | "y" | "z";
export type TranslationVector = Record<Axis, number>;
export interface TranslationTarget {
    translation?: Partial<Record<Axis, unknown>> | null;
}

export function translationOf(target: TranslationTarget | null | undefined): TranslationVector {
    return Object.fromEntries((["x", "y", "z"] as Axis[]).map((axis) => {
        const value = Number(target?.translation?.[axis]);
        return [axis, Number.isFinite(value) ? value : 0];
    })) as TranslationVector;
}

export function translatedPoint(point: Partial<Record<Axis, unknown>> | null | undefined, target: TranslationTarget | null | undefined): TranslationVector {
    const offset = translationOf(target);
    return Object.fromEntries((["x", "y", "z"] as Axis[]).map((axis) => [
        axis, (Number(point?.[axis]) || 0) + offset[axis]
    ])) as TranslationVector;
}

export function translatedBuilderExpression(expression: string, target: TranslationTarget | null | undefined): string {
    const offset = translationOf(target);
    if (!Object.values(offset).some(Boolean)) return expression;
    const literal = (n: number) => Number.isInteger(n) ? `${n}.0` : String(n);
    return `${expression}\n    .pointsOnEach { it.add(RelativeLocation(${(["x", "y", "z"] as Axis[]).map((axis) => literal(offset[axis])).join(", ")})) }`;
}
