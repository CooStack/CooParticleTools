# Shader Builder（RenderEntity）· 已归档

整个编辑器已停止维护，包括模型着色器、RenderEntity 代码生成、纹理库、后处理节点图与预览。这里保存历史源码和专属测试，沿用归档前的相对目录。它不在应用的构建、发布与常规测试范围内，也不是可以独立启动的工程。

- 原入口为 `/shader-builder` → `editors/shader_builder.html`，Vue 页面为 `apps/web/src/pages/shaderbuilder/ShaderEditor.vue`，控制器为 `apps/web/src/modules/shaderbuilder/editor/shader.entry.ts`。
- 旧项目使用 `tool: shader-builder`（别名 `shader`、`shaderbuilder`）和 `schema: shader_builder_project_v1`，草稿键为 `sb_project_v1`。当前版本拒绝打开旧项目，不会把它转换成其他类型。需要继续编辑时，请在备份后使用归档前的版本。
- 共享组件、宿主、桥接和通用渲染模块仍属于主项目，不随归档复制。PointsBuilder 预设使用的 JSZip 已迁到主项目的 `apps/web/public/editors/assets/shared/js/jszip.min.js`。

此归档不包括 DisplayEntity 或其他编辑器自身使用的预览着色器。
