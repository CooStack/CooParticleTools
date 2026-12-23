# 项目依赖与分层

桌面版由 Electron 启动本地 Python 服务，窗口加载该服务提供的 Web 页面。页面有两条独立的数据通路：独立项目走仓储；绑定工作区的工程文件、资源和导出走桌面桥。静态部署只需 Web 产物。

## 运行时调用方向

```text
Web · main.js → App.vue / router → 工作台、工作区、各编辑器
  ├─ 独立项目 → project-repository → server → HTTP /api → Python ApiRouter → ProjectStore
  │                              └→ local → localStorage
  ├─ 桌面文件 → window.cooParticlesShell → preload → IPC → Electron 主进程
  │                                                     └→ workspace-service → 文件系统 / 资源包
  └─ 嵌入编辑器 → EditorPageFrame ↔ iframe（就绪消息、导航、草稿交接）
```

- **独立项目**：`config/deployment.js` 决定仓储模式。默认优先请求服务端，调用失败时回退到浏览器本地仓储；GitHub Pages 默认使用本地仓储。桌面端还可以单独保存工程文件，仓储记录维护索引和文件路径。
- **工作区**：Web 通过桥接获取模块和包树。后台读取素材时传 `addToRecent: false`，不切换活动工作区，也不更新最近文件。批量导出在 Web 端按工程类型生成 Kotlin，Electron 解析目标位置并写盘；覆盖冲突交给界面确认。这条链路和 Python 的 `/api/export/kotlin` 分开。
- **构建依赖**：Web 使用 Vue 3、Vue Router、Vite、TypeScript，编辑器按功能使用 Blockly、Dockview 和 Three.js。Electron 使用 Node 文件接口和 `yauzl`，打包时附带 Python 后端、Web 产物、插件和内置资源。Python 核心使用 3.10+ 标准库，独立窗口模式可选 `pywebview`。

## Web：按职责选择入口

下表路径相对 `apps/web/src`。页面和服务负责装配，领域代码接收数据或最小读接口；兼容重导出留给存量调用方。

| 需求 | 入口 | 依赖边界 |
| --- | --- | --- |
| 识别、索引、路由、默认名称 | `modules/projects/project-format.ts` | 集中维护五种格式的后缀、别名和内容校验；通用 `.cp` 按内容识别。不加载工程工厂。 |
| 新建与旧版草稿 | `modules/projects/project-types.js` | 基于格式表装配各类型的创建函数和旧编辑器适配器。工作台和项目树在创建时动态导入。 |
| 枚举工作区和素材 | `modules/projects/workspace-files.ts`、`modules/projects/asset-catalog.ts` | 遍历实际模块、绑定包和子包，不依赖界面的虚拟节点。通过 `WorkspaceReader` 或 `ProjectReader` 读取，不导入具体仓储。 |
| 访问桌面能力 | `services/shell/bridge.js`、`services/shell/electron-shell.js` | 前者只读取当前窗口的桥，供主题、偏好和窗口控件使用；后者处理菜单命令、待打开工程和路由。 |
| 场景与插值 | `modules/display/project.ts`、`modules/display/scene.ts`、`modules/bezier/keyframe.ts` | 工程模型和创建函数独立于场景求值；Display 和 Animation 共用插值，Display 不再反向引用 Animation。 |
| 导出和编辑规则 | `modules/composition/kotlin-mapping.ts`、`modules/composition/tree/reorder.ts`、`modules/pointsbuilder/workspace-kotlin.ts` | 映射、树重排和文本拼接不依赖编辑器实例或桌面服务。 |
| CodeTip 编译契约 | `modules/code-tip/core-types.ts` | 编译器依赖共享的编译结果和诊断类型，类型定义不再导入编译器。 |

素材目录有两种语义：独立项目仅列出 Generator、Composition、Display；工作区保留全部工程的相对路径、模块和包，便于动画按自身文件定位新素材。只有上述三类可作为引用，引用解析与移除仍属于 Animation。

主入口不静态加载工程工厂和 Three.js。两个嵌套 PointsBuilder 路由、贝塞尔页面和资源浏览器按需加载；工作台挂载后仍会主动预取常用编辑器。构建插件按导入方区分主页面的 `three` 和编辑器的 `three-editor`。仿射变换共享列主序数值，各侧用自己的版本创建矩阵。

## 桌面与服务端：在入口装配依赖

- **Electron**：`apps/electron/src/main.js` 负责进程、窗口、对话框、IPC 和最近文件菜单。`createWorkspaceService` 接收偏好存储及资源加载器，组织工作区切换、文件操作、资源版本检查和导出冲突。涉及活动根的变更在队列中实际执行时重新校验根目录。文件规则仍由 `particle-workspace.js` 等模块执行；服务可在纯 Node 下测试。
- **Python**：`src/coo_particles_client/runtime.py` 的 `ClientRuntime` 创建项目存储、插件管理器、社交与预热服务，并把 `ApiRouter.dispatch` 传给 `LocalServer`。`server.py` 只负责 HTTP、静态文件和响应传输；`api.py` 负责业务路由、插件转发及状态码映射。`OptimizationService` 只接收目录、项目存储和插件管理器，不再持有整个运行时。

## 保留的边界与验证

`services/shell/workspace-batch.js` 仍按需调用 Composition 的 `editor/main.ts` 和 PointsBuilder 的 `editor/workspace-codegen.ts`，保留现有编辑器生成语义。后续拆分应先用相同工程对照单项与批量生成结果。Generator 的表达式和预览逻辑也仍有跨模块复用。

`apps/web/tests/dependency-layers.test.mjs` 解析 JS、TS 和 Vue 脚本，检查相对导入、重导出、类型边和字面量动态导入构成的环及禁用依赖链。主入口检查只跟踪静态边。`tsconfig.domain.json` 对列入的纯模块执行不带 DOM 的严格检查。`import.meta.glob`、插件解析、Worker、iframe 消息与 IPC 需结合构建、浏览器或集成测试验证。

```powershell
# 仓库根目录，PowerShell
pnpm --dir apps/web run typecheck
pnpm --dir apps/web test
npm --prefix apps/electron run check
npm --prefix apps/electron test
$env:PYTHONPATH = 'src'
python -B -m unittest discover -s tests -v
```

外部集成测试按需设置 `COO_ANIMATE_JAR`、`COO_DISPLAY_CP_FILE`、`COO_DISPLAY_YARN_CP_FILE` 和 `COO_MINECRAFT_CLIENT_TEST_JAR`。涉及文件变更的回归使用临时工作区；需要检查打包依赖而保留现有产物时，在 `apps/web` 使用 Vite 的 `build({ build: { write: false } })`。
