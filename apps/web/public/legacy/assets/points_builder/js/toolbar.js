export function initPointsToolbar(root, { actions, getActiveTools }) {
    if (!root) return;
    const buttons = [...root.querySelectorAll("button")];
    function sync() {
        const active = new Set(getActiveTools());
        for (const button of buttons) {
            if (button.hasAttribute("aria-pressed")) {
                const next = String(active.has(button.dataset.pointTool));
                if (button.getAttribute("aria-pressed") !== next) button.setAttribute("aria-pressed", next);
            }
        }
    }
    root.addEventListener("click", (event) => {
        const button = event.target.closest("[data-point-tool]");
        if (!button || !root.contains(button)) return;
        actions[button.dataset.pointTool]?.();
        sync();
    });
    root.addEventListener("keydown", (event) => {
        if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
        const index = buttons.indexOf(event.target.closest("button"));
        if (index < 0) return;
        event.preventDefault();
        event.stopPropagation();
        const next = event.key === "Home" ? 0 : event.key === "End" ? buttons.length - 1
            : (index + (event.key === "ArrowRight" ? 1 : -1) + buttons.length) % buttons.length;
        buttons[next].focus();
        buttons[next].scrollIntoView({ block: "nearest", inline: "nearest" });
    });
    // Canvas actions and configurable shortcuts share the same editor state.
    for (const type of ["click", "keyup", "pointerup"]) {
        window.addEventListener(type, () => queueMicrotask(sync));
    }
    sync();
    return sync;
}
