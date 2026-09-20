export function pointSelectionKey(point) {
    return [point.nodeId, point.type, point.index ?? point.nodeIndex ?? "", point.role || point.endpoint || "", ...(point.keys || [])].join(":");
}

export function mergePointSelection(current, next, additive = false) {
    const selected = new Map();
    for (const point of additive ? [...current, ...next] : next) selected.set(pointSelectionKey(point), point);
    // An anchor owns its handles; transforming both would apply the same gesture twice.
    return [...selected.values()].filter((point) => {
        if (point.type !== "handle") return true;
        return ![...selected.values()].some((anchor) => anchor.nodeId === point.nodeId
            && ((anchor.type === "node" && anchor.index === point.nodeIndex)
                || (anchor.type === "endpoint" && anchor.endpoint === (point.role === "sh" ? "s" : "e"))));
    });
}

export function selectPointsInRect(points, rect, project) {
    return points.filter((point) => {
        const screen = project(point.position);
        return screen && screen.x >= rect.left && screen.x <= rect.right && screen.y >= rect.top && screen.y <= rect.bottom;
    });
}

export function nearestSelectablePoint(points, pointer, project, radius = 14) {
    let nearest = null;
    let distance = radius;
    for (const point of points) {
        const screen = project(point.position);
        if (!screen) continue;
        const next = Math.hypot(screen.x - pointer.clientX, screen.y - pointer.clientY);
        if (next <= distance) { nearest = point; distance = next; }
    }
    return nearest;
}
