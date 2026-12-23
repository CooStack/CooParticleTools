# Shader Builder 旧集成测试契约

`editor-contracts.mjs` 可以直接用 `node --test` 执行，只检查本归档中的编辑器源码。以下断言依赖当时的宿主注册表和项目适配器，供将来恢复集成时使用，不应对当前应用执行。

## 项目定义、索引和文件

原 `project-types.test.mjs` 的第六项为 `{ type: 'shader-builder', route: 'shader-builder', defaultName: 'shader-workbench' }`。别名为 `shader`、`shaderbuilder`。它和其他项目一起参加创建、命名、结构检测与 JSON 往返测试。`project-index.test.mjs` 中，未限定类型的列表包含 `{ id: 's', tool: 'shader-builder' }`，但类型筛选器没有单独的 Shader 项。

```js
const shader = getLegacyProjectDefinition('shader_builder.html');
const shaderState = { projectName: 'Glow', model: {}, post: { nodes: [] } };
assert.equal(shader.type, 'shader-builder');
assert.equal(shader.legacy.storageKey, 'sb_project_v1');
assert.deepEqual(shader.legacy.toDraft(shaderState), shaderState);
assert.deepEqual(shader.legacy.fromDraft(shaderState), shaderState);
assert.deepEqual(shader.legacy.toFile(shaderState, 'Saved Shader'), {
  ...shaderState,
  tool: 'shader-builder',
  schema: 'shader_builder_project_v1',
  projectName: 'Saved Shader'
});
assert.equal(getProjectRoute('shader-builder'), 'shader-builder');
assert.equal(classifyProjectData({ schema: 'shader_builder_project_v1', model: {}, post: {} }).type, 'shader-builder');
const type = 'shader-builder';
const payload = createProjectPayload(type, `Route ${type}`);
assert.equal(classifyProjectData({ tool: type, payload }).type, type);
```

## 页面、主题与工作区

- `editor-migration-helpers.mjs` 和 `editor-vue-typescript-migration.test.mjs`：八个文档中 `editors/shader_builder.html` 对应 `shaderbuilder/ShaderEditor.vue` 和 `shaderbuilder/editor/shader.entry.ts`，模板编译无误；根目录和嵌套 base 均生成文档，挂载后依次安装路由、运行时和工作区。
- `theme-options.test.mjs`、`glass-surface.test.mjs`、`legacy-control-contrast.test.mjs`：文档加载 `glass-theme.css`、`corporate-clean.css`、`macos-vibrancy.css`、`japanese-fresh.css`；`control-contrast.css` 位于玻璃主题与 `custom-select.css` 之后；不再引用 `minecraft-theme.css` 或 `data-mc-theme`。
- `legacy-router-bridge.test.mjs`：查询参数 `spa_shader_builder=%2Fshader-builder` 应满足 `assert.equal(window.__legacySpaRoutes['shader-builder'], '/shader-builder')` 和 `assert.equal(window.__legacySpaRoutes.shaderBuilder, undefined)`。
- `workspace-layout.test.mjs`：`store.update('shader', layout())` 后保存并导出，`assert.deepEqual(parseWorkspace(text).layouts.shader, layout())`。
- `docking-persistence.test.mjs`：将 `shader` 与其他编辑器一起调用 `persistDockingLayout`，切换 origin 后 `hydrateDockingWorkspaces` 应从桌面偏好恢复 `dockingStorageKey('shader')` 下的原始布局。
