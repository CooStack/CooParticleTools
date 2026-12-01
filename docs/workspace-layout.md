# Workspace Layout

## Docked Editor Windows

The active builder workspaces use `src/modules/workspace/docking-workspace.ts`
and Dockview. The float action opens a separate same-origin
`workspace-popout.html` window. Existing in-page floating groups from older
layouts become separate windows when their headers are dragged beyond the
main viewport. The desktop shell allows
only that exact local URL to open as a sandboxed, resizable native child window.
It can move outside the main window or to another monitor.

Popouts reuse live editor nodes and project state. Closing the child window or
using its dock-back action returns its panels to the main workspace. Themes,
shared dropdown portals, numeric scrub rails and generator completion menus
follow the owning document. Desktop reload and restart reopen saved child windows
at their absolute screen coordinates and content size, including other monitors.
Browser-only sessions retain an in-page floating fallback.

Tab dragging uses a compact title preview. Tab insertion is indicated by a line;
split targets use an outlined region and a placement label. A tab dropped beyond
the current window requests a native popout.

With Vite running, `COO_TEST_URL` configures these browser checks:

- `node apps/web/tests/workspace-popout.browser.cjs`
- `node apps/electron/tests/workspace-popout.browser.cjs`
- `node apps/electron/tests/workspace-persistence.browser.cjs`

The persistence check uses sandboxed Electron windows and the real preferences
file, restarting a local frontend proxy on a new port. Set `COO_TEST_PRODUCTION=1`
to exercise the full Python backend and production build instead.

The older free-position layout described below remains separate from Dockview.

The shared workspace system keeps layout data separate from particle project
files. The default mode uses the existing editor grid and splitters unchanged.
Canvas mode manages the registered windows with viewport coordinates below the
application toolbar, without reparenting editor DOM or recreating renderers.

## Components

- `public/legacy/assets/shared/js/workspace-model.js`: `WorkspaceWindow`, validated
  import/export schema, named presets and a persistent current-layout draft.
- `public/legacy/assets/shared/js/workspace-geometry.js`: boundary and eight-edge
  resize calculations.
- `public/legacy/assets/shared/js/workspace-layout.js`: window registration,
  pointer/keyboard input, layering, accessible resize chrome and workspace menu.
- `public/legacy/assets/shared/js/workspace-legacy.js`: panel registrations for
  Composition, PointsBuilder, embedded Composition PointsBuilder and Shader.
- `src/components/WorkspaceLayoutControls.vue`: the Emitter registration adapter.

Each editor registers stable `objects`, `preview` and `inspector` IDs. Vue and
legacy adapters use the same controller and persistence format. Resize handles
live outside scrolling panel content; editor inputs retain their original DOM
and event contracts. Preview resizing sends `coo-workspace-resize` for legacy
renderers that otherwise listen only to browser resize events.

## Persistence

Dockview layouts use `coo-docking-workspace-v2:<editor>` in localStorage as a
synchronous cache, backed by the desktop shell's `preferences.json`. Both the
shell and standalone editor documents hydrate this cache before mounting editors,
so changing the backend port on restart does not reset layouts. Existing cached
layouts migrate to the desktop store and take precedence on same-origin reloads.
Layout changes save after a short debounce; page exit and workspace destruction
flush pending changes before Dockview disposes its panels.
Main-window exit snapshots external groups before Dockview closes the child
windows and temporarily returns their panels to the grid. Intermediate restoration
and shutdown layouts are not saved. Explicit child-window close or dock-back still
updates the saved layout. Native bounds are reapplied after the target monitor's
DPI is available.

`coo-window-workspaces-v1` contains named presets, the active preset ID, and
current layouts keyed by editor. Moving windows updates the draft, not the
saved preset. Saving overwrites the selected preset; Save As creates a separate
one. A preset can contain layouts for multiple editors. Switching the preset
applies its layout for the current editor, or the default when none is present.

Export writes a `coo-workspace` JSON file with `version: 1`, `name`, and `layouts`.
It contains no project data. Import validates editor IDs, complete window ID
sets, finite bounds, and ordering before writing anything. Name collisions get
a suffix instead of overwriting an existing preset. Files are limited to 1 MiB
and the library to 100 presets.

Window bounds are constrained to the current screen when displayed, without
discarding the saved desktop geometry merely because the viewport shrank.
The workspace menu can bring any registered window to the front, including
windows completely covered on a narrow screen.
Escape, lost capture, and focus loss cancel an active gesture. Removing a view
cleans up its handles and listeners; returning to it restores the draft.

The Bezier tool is intentionally excluded. This is a free-position window
layout, not a native multi-monitor window system or tab-group docking engine.

## Verification

Run `node --test apps/web/tests/workspace-layout.test.mjs` for model and geometry
tests. With Vite on port 5175, run `workspace-layout.browser.cjs` and
`workspace-layout-interactions.browser.cjs` under `apps/web/tests` for browser
coverage. `WORKSPACE_TEST_URL` overrides the server URL.
