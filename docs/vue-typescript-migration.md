# Vue and TypeScript Migration

## Scope and Compatibility

Authored editor code now belongs to domain TypeScript modules under
`apps/web/src/modules`, not a separate legacy namespace. Composition,
PointsBuilder, Generator, and ShaderBuilder controllers live in their domain's
`editor` directory. Shared controls, themes, preview, workspace, project storage,
and utilities live with their corresponding domains. The unused blog is removed.

Vue templates live under `apps/web/src/pages/<domain>`. Integration belongs to
`src/modules/editor-host`, including the document manifest, Vue bootstrap,
navigation, global compatibility contracts, and redirects. CSS, images, fonts,
vendor scripts, and other static assets live under `public/editors/assets`.

Vite generates canonical `/editors/` iframe shells. Old `/legacy/` document URLs
are generated redirect-only compatibility outputs, not public source HTML.
Redirects retain the query string and hash so existing project and iframe
context links remain usable.

| Path relative to `/editors/` | Vue page relative to `src/pages/` |
| --- | --- |
| `pointsbuilder.html` | `pointsbuilder/PointsBuilderEditor.vue` |
| `composition_pointsbuilder.html` | `pointsbuilder/PointsBuilderEditor.vue`, composition prop |
| `composition_builder.html` | `composition/CompositionEditor.vue` |
| `generator.html` | `generator/EmitterEditor.vue` |
| `shader_builder.html` | `shaderbuilder/ShaderEditor.vue` |
| `bezier.html` | `bezier/BezierEditor.vue` |
| `assets/composition_builder/bezier_tool.html` | `composition/CompositionBezierEditor.vue` |
| `assets/code_tip/index.html` | `code-tip/CodeTipPage.vue` |

The shared PointsBuilder template must preserve both conditional variants,
including their return controls and storage contexts. Keeping a served path
does not by itself verify iframe messaging, worker loading, or editor startup.
The manifest stores module-relative entry identifiers, such as
`pointsbuilder/editor/pointsbuilder.entry`. Bootstrap resolves these as
`../${definition.entry}.ts` through the `../**/*.entry.ts` glob. Components resolve
through `../../pages/**/*.vue`; workspace and navigation are explicit entries.

## Verification

Final migration verification:

- Production build passes.
- Web tests: 770 passed, none skipped.
- Entry/Vue strict checks and nine selected domain/helper modules pass
  `pnpm typecheck`; this intentionally does not cover every dynamic controller.
- Electron tests: 39 passed, one skipped because Windows disallows the required
  file symlink; Python tests: 8 passed.
- Workspace browser regression passes for all five editors, including moving,
  resizing, cancellation, layout import/export, reload and mobile containment.
- PointsBuilder toolbar, transforms, shortcuts and responsive browser tests pass.
- Production document, canvas, round-trip and redirect scenarios were exercised
  across the full run and focused follow-ups. The final CodeTip/Emitter run
  passed all six selected cases. The final development CodeTip/redirect run
  passed all four cases after refreshing Vite's dependency cache.

CodeTip now loads the exact same TypeScript 5.9.3 compiler from a build-emitted
local asset, avoiding the CDN timeout found during production testing. Classic
worker messages, diagnostics and source maps remain unchanged; standalone
workers without an asset URL retain their pinned compatibility fallback.
The preexisting Monaco `editor.isDisposed()` call was replaced with explicit
disposal state and verified for font/layout callbacks and repeated disposal.

129 retained authored editor JavaScript modules were moved to TypeScript.
Nine unused blog modules and their assets were deleted. Eight former HTML
documents are represented by seven Vue pages; both PointsBuilder variants share
one component. `src/legacy`, `public/legacy` and `public/legacy-home` no longer
exist. The only executable JavaScript retained in public is third-party JSZip.

Run the Node tests from `apps/web` using Node 24:

```powershell
npm test
```

The repository root has no `test` script. Tests import TypeScript directly using
Node's native support. Source-execution harnesses erase TypeScript syntax before
passing code to `Function`; this is not a type-checking step.

Source-reading tests now inspect TypeScript and Vue templates. Assertions about
document head assets and startup belong to `src/modules/editor-host/documents.ts`
and `src/modules/editor-host/bootstrap.ts`, not deleted public HTML.
`editor-migration-helpers.mjs` maps canonical document paths to Vue templates;
`editor-vue-typescript-migration.test.mjs` verifies the integrated contracts.
Behavioral assertions about
storage, references, Kotlin generation, preview calculations, themes, and
control contracts remain in place. Browser `.cjs` tests require separate
execution against a running application; old document links use compatibility
redirects while canonical editor links use `/editors/`.

### Baseline

On September 20, 2026, the unmodified `ab1508b` snapshot was tested in a detached
temporary worktree with Node `v24.18.0`, sharing the installed web dependencies.
Result: **757 tests, 753 passed, 4 failed, none skipped**.

Preexisting failures:

- `glass-surface.test.mjs`: `small repeated controls never get their own backdrop-filter`.
- `glass-surface.test.mjs`: `the pointer light never lands on a surface that would re-blur`.
- `pointsbuilder-instance.test.mjs`: `N 添加菜单保持双列卡片并隐藏组效果，右键菜单提供创建入口`.
- `pointsbuilder-instance.test.mjs`: `环形放置 V/R 快捷操作直接修改自身参数，不创建包装组`.

The glass tests could not find the expected combined settings/code-panel CSS
selector. Both PointsBuilder failures extracted an empty source section before
checking their existing behavior regexes. These failures precede this migration;
they must not be counted as new regressions or silently removed.

#### Why the Four Failures Disappeared

The failures were Windows checkout line-ending artifacts, not behavioral fixes.
System Git has `core.autocrlf=true`. The detached baseline checkout contained
1,142 CRLF sequences in `glass-theme.css` and 20,632 in PointsBuilder `main.js`.
The corresponding Git blobs and integrated files used LF. The glass CSS is
identical to the baseline Git blob after line-ending normalization.

The two glass assertions search for a combined selector containing a literal
LF between `.settings-panel,` and `.code-panel`. The two PointsBuilder assertions
extract functions using LF-only boundaries (`;\n}` and `\n    }\n\n    function`).
CRLF prevents those searches from matching, although the behavior being checked
is present.

To isolate the cause, the unchanged `ab1508b` checkout was rerun with a Node
`--import` data-URL preload wrapping `fs.promises.readFile`. It replaced CRLF
with LF only for reads of those two source files and used
`syncBuiltinESMExports()` to update named filesystem imports. No files or test
assertions were modified. That full baseline run passed **757/757**.
Neither `stripTypeScriptTypes` nor the migrated template helpers participates in
these four source reads. Their earlier pass in the integrated workspace came
from the files already having LF line endings. The assertions remain sensitive
to a future CRLF checkout.

### Integrated Result

After domain relocation, the shared workspace passed `npm test` on September
20, 2026 using Node `v24.18.0`: **768 tests, 768 passed, 0 failed, none skipped**.
`git diff --check` also passed for the owned tests and documentation. The only
remaining old namespace strings in the migration tests are explicit absence
assertions, not source imports or runtime paths.

After the final naming and index-redirect changes, the affected test files
passed **86/86**, followed by **three consecutive full runs of 768/768**.
Both `editors/index.html` and the generated `legacy/index.html` compatibility
index are verified to redirect to the workbench under root and nested bases.
The generator's source assertion now checks `code-highlight.ts`.

Earlier, before relocation, the shared workspace passed `npm test` using
Node `v24.18.0`: **765 tests, 765 passed, 0 failed, none skipped**. The four
baseline assertions remain present and pass against the migrated sources.
This result describes the shared checkout at verification time, including
concurrent implementation work; it is not a claim that test path edits repaired
those preexisting failures.

Eleven added tests cover the manifest's eight canonical URLs, Vue template
compilation, generated shell asset order and base paths, rendered PointsBuilder
prop variants and unique IDs, bootstrap ordering and failure reporting, asset
ownership, component stylesheet precedence, and preload URL generation without
executing editor modules, plus iframe readiness messaging and deferred host
initialization. The shell-generation test invokes the real Vite plugin in an
isolated temporary directory and executes its redirect module to verify root
and nested deployment bases, query strings, and hashes.
Bootstrap tests execute the actual type-erased bootstrap with stubbed Vue and
browser services; PointsBuilder variant tests use Vue server rendering. Neither
is a substitute for a real browser session.

The stylesheet harness models head queries and moving existing nodes.
For both Bezier documents, `componentStylesFirst` moves only newly loaded
component styles before the original shell styles, preserving each group's
order before Vue mounts. Other documents retain append order. Empty initial
styles and components that add no styles are covered as well.

One full run executed concurrently with the baseline verification hit the
timer-sensitive `preview rebuild requests coalesce and freeze lifecycle timing
while queued` assertion (`0 !== 1`). A subsequent standalone full run passed
765/765 without changing that test or its implementation. This intermittent
failure is separate from the four reproducible CRLF baseline failures.

That preview-cache test has now been made deterministic with Node mock timers
and a controlled `performance.now()`. Its stale first request schedules a second
callback; the old wall-clock sleep could expire before that callback under load.
The test drains the scheduled callbacks and still requires exactly one build,
unchanged animation timing while queued, an exact completion timestamp, cleared
queue/handle state, and no duplicate build after advancing timers again. No
production scheduling behavior or behavioral assertion was removed.

After the final iframe startup change, the two affected test files passed
**22/22**. The full suite ran **767 tests: 766 passed, 1 failed**, with the same
timer-sensitive preview-cache assertion above; all startup tests passed.
The bootstrap harness checks that standalone windows do not notify themselves,
iframes post once to their parent origin only after runtime completion, and
failed initialization never posts readiness. The frame harness checks deferred
context/snapshot handling, source and origin rejection, preservation of existing
saved-state guards, and ordinary load behavior for unmarked documents.

Those counts describe the verification before domain relocation. Relocated
verification also checks that obsolete source/public namespaces and blog
implementation directories are absent, while domain editor implementations
are TypeScript and only vendor JavaScript remains among public assets.

The preload test follows the integrated virtual preload module, which produces
development URLs and production Rollup chunk URLs without importing editor
controllers for execution. Preload URLs now point at
`src/modules/composition/editor/main.ts` and
`src/modules/pointsbuilder/editor/main.ts` in development, with emitted chunk
URLs in production. Static assets remain public, under `/editors/assets/`.

## Declarative Curve Editors

The standalone Bezier and embedded Composition Bezier documents now own their
state, template events, canvas refs and cleanup in typed Vue components and
domain composables. Their former side-effect `bezier.entry.ts` controllers were
deleted rather than retained as empty entry shims. The document host accepts an
optional runtime entry; its tests cover self-contained mounting, readiness and
unmounting, alongside transitional controller-backed documents.

The shared custom-select enhancer now has explicit option/group models, typed
instance registries, DOM narrowing and typed numeric pointer state. Its browser
regression test covers keyboard selection, input/change events, programmatic
value and label synchronization, disabled options, cloned controls, body-only
text interaction, inert rail clicks, bounded rail dragging and teardown.

The Composition hierarchy now renders through recursive Vue components with
typed presentation snapshots and action callbacks. The old tree HTML renderer,
popover HTML construction and root event delegation are removed. Domain
selection/history operations and gizmo behavior remain on the existing editor
host while tree rendering, menus and drag lifecycle belong to Vue.

`NumericInput.vue` and `VectorInput.vue` now use typed script setup.
The subsequent CodeTip checkpoint also replaced `generator/parameter-values.js`
and its declaration shim with a strict TypeScript implementation. Its numeric,
vector, binding and deferred-commit behavior matched the original in 2,607
parity cases.

Verification at this checkpoint:

- Editor-host migration tests: 11 passed.
- Custom-select numeric and theme tests: 16 passed.
- Shared custom-select browser regression: passed.
- Composition tree model/action/drag/lifecycle tests: 13 passed.
- Standard scoped entry/domain typechecks: passed, without `allowJs` overrides.
- Production build: passed.
- Final full unit run: 796 passed.
- Development editor/compatibility browser run: 20 of 20 passed.
- Production Composition/curve editor and compatibility run: 8 of 8 passed.
- Composition tree geometry/history/cancel browser test passed against the
  canonical current development URL, not its former hardcoded server.
- Screenshot inspection found missing tree mask icons despite successful
  interaction tests. Base-aware asset URLs fixed them; a rebuilt production
  Composition/compatibility run passed 4 of 4, and desktop screenshot inspection
  confirmed visible toolbar, project, duplicate and delete icons.

The original browser reports for each curve editor are under ignored
`test-results/bezier-vue` and `test-results/composition-bezier-vue`.

## CodeTip Vue Migration

CodeTip now uses a typed Vue page, editor/preview panels, type-library and
mapping panels, and a `useCodeTip` composable. Five obsolete DOM-oriented
modules were removed: `codeTip.ts`, `uiPanels.ts`, `typeLibraryPanel.ts`,
`typeMappingPanel.ts`, and `code-tip.entry.ts`. The existing public demo API
remains available after initialization, and is removed on unmount.

Monaco integration, completions, extra libraries, diagnostics, compiler worker,
and preview transport have explicit TypeScript contracts. The iframe runtime
is authored in `sandbox-runtime.ts`; a Vite build plugin compiles it into classic
JavaScript for the isolated preview document. The remaining iframe HTML is
generated transport output, not a second authored business page or controller.
CodeTip's complete module directory and the sandbox build plugin are included
in strict checking.

Vue documents can expose a readiness promise. Bootstrap awaits it before
announcing readiness and unmounts failed initialization. Tests cover pending
Monaco/builtin declarations at unmount, stale compilation results, worker
failures, diagnostics preservation, console text escaping, keyboard execution,
import/export/persistence, and disposal of models, listeners and workers.

Checkpoint verification:

- Full unit suite: 825 passed, no failures or skips.
- Standard entry/domain typechecks and production build passed.
- CodeTip development and production interaction tests passed.
- Side-panel browser tests passed for libraries, mappings and persistence.
- Side-panel screenshot dimensions match the baseline. The library panel was
  pixel-identical; mapping differences were 0.17% desktop and combined panel
  differences 0.08% mobile, with the custom dropdown retaining its 36px footprint.
- One development run hit a 30-second readiness timeout while Monaco was still
  loading from its existing pinned CDN. A subsequent network probe observed
  successful responses and readiness; the production interaction test passed.
  Monaco's external loading dependency remains.

## Limitations

- Renaming JavaScript to TypeScript and successfully compiling it through Vite
  does not establish full static type safety. A separate complete type-check is
  needed before making that claim; compatibility code may retain unchecked or
  loosely typed boundaries.
- Vue owns the document templates and mounting lifecycle, but imperative inner
  DOM construction, event handlers, and legacy controller state remain wherever
  not explicitly refactored. This is not a claim that every editor is a
  declarative Vue component tree.
- Unit tests and source assertions do not replace browser verification of
  WebGL, pointer interactions, numeric scrubbing, iframe round trips, or all
  desktop/Electron paths.
- Development shells and production output must both be checked. A working
  development import alone does not prove hashed chunks, worker assets, nested
  legacy routes, or deployment base paths work in a production build.
