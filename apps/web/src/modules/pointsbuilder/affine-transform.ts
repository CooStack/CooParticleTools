// 主页面与嵌入编辑器使用不同版本的 Three.js，只共享列主序数据，不跨版本传递 Matrix4。
export function affineElements(values?: unknown): number[] {
    return Array.isArray(values) && values.length === 16 && values.every(Number.isFinite)
        ? values : [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
}

export function affineKotlin(values: unknown, format: (value: number) => string) {
    const m = affineElements(values);
    const rows = [0, 1, 2].map((row) =>
        `    it.${"xyz"[row]} = ${format(m[row])} * x + ${format(m[row + 4])} * y + ${format(m[row + 8])} * z + ${format(m[row + 12])}`);
    return [".pointsOnEach {", "    val x = it.x", "    val y = it.y", "    val z = it.z", ...rows, "}"].join("\n");
}
