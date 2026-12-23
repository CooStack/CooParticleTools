# CooParticlesAPI Tools Client

Local Electron client for the migrated CooParticlesAPI composition and generator
tools. The migrated web app lives in `apps/web`; the Python runtime serves it
locally, provides compatible APIs for projects and exports, and leaves a small
plugin surface for local extensions. Electron launches that Python runtime inside
a desktop window.

## Quick Start

Run the Electron shell:

```powershell
cd D:\CodeSources\web\CooParticlesAPITools
py scripts\run_electron.py
```

也可以直接运行根目录入口：

```powershell
python run_electron.py
```

这个入口只用于开发调试：它准备 Node/Electron，然后启动源码 Python
运行时。发布版不需要执行 Python 脚本。

If you prefer package scripts:

```powershell
npm run electron
```

## Electron Shell

The Electron shell is in `apps/electron`. It starts the Python backend, waits for
`/api/health`, then opens the local app in a native Electron window.
Electron 43 requires Node.js 22.12 or newer.

The desktop window opens the project workspace. Independent projects and older
JSON files still open in their matching editor. Native menus provide
project new/open/save/save-as, Kotlin export, recent files, plugins, reload,
DevTools, zoom, and fullscreen controls.

```powershell
cd D:\CodeSources\web\CooParticlesAPITools
py scripts\run_electron.py
```

Equivalent manual commands:

```powershell
cd D:\CodeSources\web\CooParticlesAPITools\apps\electron
npm install
$env:COO_PARTICLES_WEB_ROOT = "D:\CodeSources\web\CooParticlesAPITools\apps\web"
$env:COO_PARTICLES_PYTHON = "py"
npm run dev
```

`pnpm install` / `pnpm run dev` also works.

### Minecraft 1.21.1 预览资源

Electron 默认使用内置 1.21.1 资源。安装后不需要 Minecraft、客户端 JAR 或联网，即可在工作区按中文名称浏览方块和物品，并在 `.cpd` 和 Animation 中预览。需要使用别的本地 1.21.1 客户端资源时，可在工作区选择客户端包，也可随时「恢复内置资源」。旧工作区已选择的包继续有效；文件丢失或无效时会提示修复，不会静默切换或改写工作区配置。独立素材使用内置资源，不读取某个工作区的本地 JAR。

正常开发启动和 Windows 打包会先校验本地资源产物，如缺失则从 Mojang 下载锁定版本。已取得原版客户端和简体中文语言文件时，也可从仓库根目录离线准备：

```powershell
pnpm --dir apps/electron prepare:minecraft --client '<1.21.1 客户端 JAR>' --zh-cn '<zh_cn.json 或启动器对象文件>'
pnpm --dir apps/electron dist:win
```

也可用环境变量 `COO_MINECRAFT_CLIENT_JAR`、`COO_MINECRAFT_ZH_CN` 指定输入。输入和生成物均校验 SHA-256；产物位于 `apps/electron/build/minecraft/1.21.1-resources.zip`，发布包将其放在 `resources/minecraft/`。ZIP 只含版本元数据、语言、用于预览的方块状态、模型、纹理及纹理动画元数据；不含原版客户端 JAR、Java 字节码、声音或世界数据，也不提交原版资源到 Git。对外分发含原版资源的构建前需自行确认分发权限。此资源包不增加新游戏版本或原版渲染能力，不改变 Kotlin 导出。

## 项目工作区

在桌面端打开一个 Java / Kotlin 项目根目录，再绑定模块和根包名。如果工作区根目录已有 `src/main/kotlin` 或 `src/main/java`，可直接选择「绑定主模块」，无需再次选择模块目录。Kotlin 仍导出到根目录的 `src/main/kotlin`。每次只打开一个工作区，通过「文件 → 打开工作区」可以换到另一个项目根目录，「文件 → 独立项目」保留原有入口。

[Shader Builder（RenderEntity 模型与后处理链）](legacy/shader-builder/README.md) 已归档，不再维护或发布。旧项目与草稿不会被自动迁移、覆盖或删除。如需编辑，请使用归档前的版本。DisplayEntity 不受影响。

项目树按模块、`src/main/kotlin` 和包层级显示。右键包可以创建子包、Emitter (`.cpe`)、Composition (`.cpc`)、Animation (`.cpa`) 或 PointsBuilder (`.cpb`)。拖动树右侧的分隔线可调整宽度，宽度会在下次启动时恢复。

要在绑定根包旁边创建同级包，右键它的父包，选择「新建 → 子包」。支持用 `effects.fire` 一次创建多级包。新包立即在 `particle-tools` 中创建目录；手动导出 Kotlin 时，才在绑定模块的 `src/main/kotlin` 下创建对应路径。

将工具项目拖到另一个包即可移动。动画项目对该素材的引用会随之更新；已有 `.kt` 文件保持原样，下次手动导出才使用新位置。目标包已有同名项目时不会移动。

例如，`common` 模块的 `cn.coostack.effects.Wave` 存在 `particle-tools/common/cn/coostack/effects/Wave.cpe`，编辑时自动保存。手动导出 Kotlin 才会写入 `common/src/main/kotlin/cn/coostack/effects/Wave.kt`；目标不存在时会创建目录和文件。

右键包选择「导出包内所有项目为 Kotlin」，只导出当前模块中该包及其子包的项目。项目树顶部的「导出全部 Kotlin」仍导出所有已绑定模块。遇到已有 `.kt` 时，「取消」跳过当前文件，「取消所有」停止本次导出；「覆盖一次」只覆盖当前文件，「覆盖所有」覆盖本次剩余冲突。Windows 安装包会注册 `.cp`、`.cpe`、`.cpc`、`.cpb`、`.cpa` 文件关联；通用 `.cp` 按内容选择编辑器。

在 Animation 的素材栏可以引用已有 Emitter / Composition，也可以新建素材。双击素材进入原编辑器，「返回 Animation」会保存素材并恢复动画视图。素材和片段分开保存：删除片段不会删除源文件，失效引用可以重新定位。

时间线按分支组织，一条分支可以放多个实例。片段的出场和结束相对于所属分支；子分支默认随父分支启动。选中实例，点击「在此实例结束后接续」，再设置「延迟 tick」，即可安排后续素材。也可以在分支属性中等待另一整条分支（含其子分支）结束。等待依据是实例的有效停止时间，不是路径终点或最后一颗粒子消散的时间。旧项目的阶段仍按原顺序等待。

从项目树把 `.cpe` / `.cpc` 拖到素材栏只建立引用，拖到轨道则同时创建实例。落在片段左、右侧分别插在前面、接在后面，上、下边缘与目标同时启动。落在分支片段的右端会接在整个分支之后。吸附关系跟随目标时长变化，可在实例属性中解除。

子分支作为父轨道里的嵌套片段显示。点片段上的箭头折叠或展开；拖右柄裁剪整个子树，再向右最多恢复到最后一个任务的自然终点。裁剪不改源素材，尚未启动的任务不会创建。下方配置区编辑所选实例、变量和关键帧；沿时间线上下两条分隔线拖动可调整高度。

实例勾选「公开运行状态」后，其运行标志可驱动布尔参数，也可作为分支「启动判定」的输入。判定在分支的启动 tick 采样一次，未命中时不启动该子树；这不会挪动其他已编排片段。状态在每个 tick 创建新实例前读取，因此同 tick 刚出场的实例从下一个 tick 起可见。公开状态不会延长该实例的生命周期。

时间线上用滚轮左右浏览。`Shift + 滚轮` 只调整鼠标所在轨道的高度，向上拉高、向下压低。在左侧轨道名称栏按住 `Ctrl` 单击可恢复该轨道的默认高度。`Alt + 滚轮` 以鼠标为中心缩放时间刻度。点击轨道区后，按 `\` 显示全长，方向键 `←` / `→` 逐 tick，空格播放或暂停。拖片段的两端裁剪，拖到另一条分支可换轨。选中片段按 `Delete`，或点实例列表的垃圾桶，只会删除该实例。

右键主轨或子分支可以在该位置新建分支。右键子分支可从「颜色」子菜单选择 10 种颜色，或删除整个子树。删除前会列出子分支和实例的数量；若有外部节点等待或引用它，先解除对应引用。

动画变量有独立轨道。在播放头处点轨道的 `+`，或双击轨道空白处添加关键帧。从空白处拖出选框，可跨轨选择；按住 `Shift` 可追加选择。左右拖动菱形调整时间，数值轨还可上下调值。右键关键帧选择「保持」「线性」或「贝塞尔」，设置从上一帧到所选帧的插值；贝塞尔的两个圆形控制柄可以直接拖动。布尔、文本及超出安全整数范围的 Long 保持离散。变量关键帧使用动画绝对 tick，实例赋值使用相对出场 tick。

向量可用一条共享进度曲线从 A 过渡到 B，端点用 XYZ 控件编辑；也可切换为三条独立轴，各自设时间、数值和控制柄。选中向量关键帧后，3D 视口以 XYZ 坐标显示变量的轨迹、关键帧和播放头当前值。保持插值的跳变不画成连续运动。

右键时间线片段或实例列表中的项目，可创建临时路径、创建公共路径、创建变量、编辑实例变量或删除实例。临时路径条嵌在实例色块下半部：拖中间平移，拖两端修改相对出场的移动区间，不改变实例寿命。公共路径可以被其他实例引用。右键创建的变量只属于当前实例，在「实例变量」面板编辑；可在赋值轨道中选择它来驱动源素材的可写字段，不修改源文件。

启用自动停止使用实例自己的 `结束 tick - 出场 tick`；停止发射不会清空仍存活的粒子。导出运行代码时，素材类与动画类需要一起导出；在客户端调用生成类的 `play(world, origin)`。

`.cpa` 导出的 Kotlin 通过 `AnimateManager.displayAnimateClient` 播放 `Animate`。实例是独立的 `action`，嵌套分支使用 `branch`、`thenParallel`、`waitTicks` 和 `thenWhen` 编排。点击 3D 预览后，空格切换播放和暂停，左右方向键前后移动 1 tick，按住 Shift 则移动 5 tick。

Composition 在结束 tick 进入 `DISABLE`：路径移动和动画变量写入结束，后续分支可以启动，已配置的淡出或回缩在原位置继续。素材的「消散延迟」决定回收时间；它为 0 且配置了自动退场效果时，Animation 给该实例留出对应的效果时长，不改写 `.cpc`。未配置退场效果或消散延迟的实例仍直接结束显示。

## DisplayEntity 动作与变换

在 DisplayEntity 的动作时间线上选中同轨的后一枚数值关键帧，展开「关键帧属性」并点击「曲线」，即可编辑从上一帧到这一帧的过渡。可选保持、线性或贝塞尔，也可直接点缓入、缓出、缓入缓出。拖动两个控制点或用方向键微调；横轴表示时间，纵轴表示进度。Esc 取消本次拖动。

拖动视口手柄时，按住 Ctrl 粗吸附、Shift 细吸附，松开恢复自由拖动。移动和轴心按 0.1 / 0.01 单位吸附，旋转按 15° / 1° 吸附，缩放按 0.1 / 0.01 倍率吸附。两键同时按住时采用细吸附。

在 Animation 中给展示实例指定动作后，连续正向播放会在相邻 tick 间按动作曲线更新模型，即使实例本身没有移动路径。暂停、跳转和逐帧查看时显示指定 tick 的姿态。

## Windows 安装包

先安装构建依赖：

```powershell
py -m pip install -r requirements-build.txt
cd apps\electron
pnpm install
```

生成 Windows NSIS 安装包：

```powershell
.\scripts\package-windows.ps1
```

也可以双击 `scripts\package-windows.bat`，或在已安装 pnpm 的环境中运行：

```powershell
npm run package:win
```

`npm run package:win` 只是调用外层脚本，实际构建仍使用 pnpm。脚本会检查
Node.js 22.12+、`py` 和 `pnpm`，自动安装 Web、Electron、PyInstaller 构建依赖，
随后构建前端、冻结 Python 后端并生成安装包。已经安装好依赖时，可跳过安装步骤：

```powershell
.\scripts\package-windows.ps1 -SkipInstall
```

产物位于 `dist\windows\CooParticlesAPI-Tools-<version>-Setup.exe`。安装包内含
Electron、预构建前端和冻结后的 Python 后端，目标电脑不需要安装 Python 或
Node.js。重复运行同一个安装包或安装更高版本时，会覆盖程序文件并保留用户数据。
项目、插件和缓存位于 `%LOCALAPPDATA%\CooParticlesAPITools`；Electron 偏好设置
和最近项目记录位于 `%APPDATA%\coo-particles-api-tools`。

修改发布版本号时，只需要修改根目录 `package.json` 中的 `version`。打包脚本会在
构建时把这个版本注入 Electron 应用，例如从 `0.1.1` 改为 `0.2.0`：

```powershell
npm pkg set version=0.2.0
.\scripts\package-windows.ps1 -SkipInstall
```

`apps/electron/package.json` 不再单独维护发布版本；不要修改 `build.appId`，否则 NSIS
可能把它识别成另一款应用，无法执行覆盖升级。

Optional Electron shell environment:

```powershell
$env:COO_PARTICLES_REBUILD = "1"
$env:COO_PARTICLES_SKIP_BUILD = "1"
$env:COO_PARTICLES_WEB_ROOT = "D:\CodeSources\web\CooParticlesAPITools\apps\web"
$env:COO_PARTICLES_NODE = "C:\Path\To\node.exe"
$env:COO_PARTICLES_PORT = "39920"
```

If Node is installed but not on `PATH`, pass it to the launcher:

```powershell
py scripts\run_electron.py --node "C:\Path\To\node.exe"
```

Electron now rebuilds the frontend when the source signature changes. Set
`COO_PARTICLES_SKIP_BUILD=1` only when an existing frontend build should be
used unchanged.

If Electron binary download is slow or blocked, configure an Electron mirror
before running the launcher:

```powershell
$env:ELECTRON_MIRROR = "https://npmmirror.com/mirrors/electron/"
```

## Python Runtime

The Python app still provides the local HTTP runtime used by Electron. You can
run it directly for debugging:

```powershell
py -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -e .
```

Useful runtime modes:

```powershell
python -m coo_particles_client --headless
python -m coo_particles_client --browser
python -m coo_particles_client --skip-build
python -m coo_particles_client --node C:\Path\To\node.exe --rebuild
```

By default the server tries `http://127.0.0.1:3001`. If the port is busy, it
uses the next free port.

## What This Provides

- A Python local runtime around the existing Vue tools.
- A local static server with history fallback for the Vue router.
- Compatible `/api/projects`, `/api/catalog`, `/api/export`, `/api/health`, and
  `/api/social/bilibili/stat` endpoints.
- Local project persistence under the user data directory.
- Frontend build caching with local-client environment variables.
- Static asset cache headers for local runtime performance.
- Plugin discovery from `plugins/` and the user data plugin directory.
- Optimization endpoints for prewarming indexes and asset metadata.

## Editor UI Components

Emitter、Composition 和 PointsBuilder 的编辑控件入口位于 `apps/web/src/components/`，共享 legacy 页面入口位于 `apps/web/public/legacy/assets/shared/`。

- `apps/web/src/components/NumericInput.vue`：Vue 数值、整数和 Long 输入入口。正文区域保持可编辑和可框选；只有右侧窄 rail 支持垂直 numeric scrubbing，表达式或空值时自动禁用。
- `apps/web/src/components/VectorInput.vue`：Vue Vec3、RelativeLocation、Vector3f 输入入口，固定使用横向三列；颜色模式提供调色板、HEX 输入和 RGB 通道。
- `apps/web/src/components/CollapsibleCard.vue`：Vue 卡片骨架入口，提供统一边界、header actions、键盘语义和展开/折叠动画。
- `CParticleForceEditor.vue`：GPU 粒子处理力编辑器；Emitter 的 CPU 粒子处理力仍由 `GeneratorPage.vue` 的命令队列分支承载。
- `CParticleMaskEditor.vue`、`CParticleResourceEditor.vue`：CParticle 掩码和资源编辑器。
- `apps/web/src/modules/theme/custom-select.js`：Vue shell 安装入口，负责加载并刷新共享选择框实现。
- `apps/web/public/legacy/assets/shared/js/custom-select.js`：legacy 与 Vue shell 共用的选择框和 legacy 数值增强入口。原生元素只作为值同步和无脚本回退契约保留；可见选择面板由主题化 listbox 接管，支持键盘操作、动态 DOM 刷新和展开动画。
- `apps/web/public/legacy/assets/shared/css/custom-select.css`：custom select、numeric scrubbing rail 的共享主题样式入口。

Vue 组件从对应文件直接导入；Vue shell 在 `apps/web/src/main.js` 中安装 shared custom-select。legacy 页面通过其页面入口脚本调用 `installCustomSelects()`，动态生成的控件由同一 MutationObserver 自动接管。

入口页面：

- Emitter：`apps/web/src/pages/GeneratorPage.vue`
- Composition：`apps/web/src/pages/CompositionBuilderPage.vue`，运行时加载 `apps/web/public/legacy/composition_builder.html`
- PointsBuilder：`apps/web/src/pages/PointsBuilderPage.vue`，运行时加载 `apps/web/public/legacy/pointsbuilder.html`

新增编辑字段时必须复用这些入口，并遵守仓库根目录 `AGENTS.md` 中的 UI 规则；业务页面不得直接新增可见原生 `<select>` 或 `<input type="number">`。

## Data And Runtime Paths

Runtime build output is written to `runtime/web-dist`.

User data defaults to:

```text
%LOCALAPPDATA%\CooParticlesAPITools
```

Override with:

```powershell
$env:COO_PARTICLES_CLIENT_DATA_DIR = "D:\Somewhere\CooParticlesToolsData"
$env:COO_PARTICLES_WEB_ROOT = "D:\CodeSources\web\CooParticlesAPITools\apps\web"
$env:COO_PARTICLES_NODE = "C:\Path\To\node.exe"
```

## Plugin Shape

Create a folder under `plugins/` or under the user data `plugins/` directory:

```text
plugins/my-plugin/
  plugin.json
  plugin.py
```

`plugin.json`:

```json
{
  "id": "my-plugin",
  "name": "My Plugin",
  "version": "0.1.0",
  "enabled": true,
  "entrypoint": "plugin.py"
}
```

`plugin.py`:
  
```python
def register(context):
    @context.route("GET", "/ping")
    def ping(request):
        return {"ok": True, "plugin": context.plugin_id}
```

The route is exposed as:

```text
GET /api/plugins/my-plugin/ping
```

## Verification

```powershell
py -m unittest discover
```
