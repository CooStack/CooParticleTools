export interface SelectionIdentity {
    nodeId: string;
    type: string;
    index?: number;
    nodeIndex?: number;
    role?: string;
    endpoint?: string;
    keys?: readonly string[];
}

export interface ScreenPoint {
    x: number;
    y: number;
}

export interface SelectionRect {
    left: number;
    right: number;
    top: number;
    bottom: number;
}

export interface SelectionPointer {
    clientX: number;
    clientY: number;
}

export type Projection<P> = (position: P) => ScreenPoint | null | undefined;

export function pointSelectionKey(point: SelectionIdentity): string {
    return [point.nodeId, point.type, point.index ?? point.nodeIndex ?? "", point.role || point.endpoint || "", ...(point.keys || [])].join(":");
}

export function mergePointSelection<T extends SelectionIdentity>(current: readonly T[], next: readonly T[], additive = false): T[] {
    const selected = new Map<string, T>();
    for (const point of additive ? [...current, ...next] : next) selected.set(pointSelectionKey(point), point);
    // An anchor owns its handles; transforming both would apply the same gesture twice.
    return [...selected.values()].filter((point) => {
        if (point.type !== "handle") return true;
        return ![...selected.values()].some((anchor) => anchor.nodeId === point.nodeId
            && ((anchor.type === "node" && anchor.index === point.nodeIndex)
                || (anchor.type === "endpoint" && anchor.endpoint === (point.role === "sh" ? "s" : "e"))));
    });
}

export function selectPointsInRect<T extends { position: unknown }>(points: readonly T[], rect: SelectionRect, project: Projection<T["position"]>): T[] {
    return points.filter((point) => {
        const screen = project(point.position);
        return screen && screen.x >= rect.left && screen.x <= rect.right && screen.y >= rect.top && screen.y <= rect.bottom;
    });
}

export function nearestSelectablePoint<T extends { position: unknown }>(points: readonly T[], pointer: SelectionPointer, project: Projection<T["position"]>, radius = 14): T | null {
    let nearest: T | null = null;
    let distance = radius;
    for (const point of points) {
        const screen = project(point.position);
        if (!screen) continue;
        const next = Math.hypot(screen.x - pointer.clientX, screen.y - pointer.clientY);
        if (next <= distance) { nearest = point; distance = next; }
    }
    return nearest;
}
