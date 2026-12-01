# Emitter 路径编辑实现与验证

日期：2026-09-19。依据当前本地 API 工作树，不以已发布版本或远程 HEAD 代替未提交源码。

## 实际 API

API 根目录：`D:/CodeSources/java/mods/CooParticlesAPI-MultiPlatform/common/src/main/`。

- CPU：`network/particle/emitters/command/ParticlePathCommand.kt`。
- GPU：`cparticle/force/CParticleForce.kt` 中的 `CParticleForce.Path`。
- 路径定义、槽位、采样与求值：`cparticle/path/` 中的 `CParticlePathGeometry`、`CParticlePathLibrary`、`CParticlePathDefinition`、`CParticlePathCpuEvaluator`。
- 示例：API 仓库中使用 `ParticlePathCommand` / `CParticleForce.Path` 的测试发射器。

上面的 Kotlin 路径均相对 `kotlin/cn/coostack/cooparticlesapi/`。

两种 Command 都接管**粒子位置**，不移动发射源；不是吸引力或速度跟踪。
CPU 在预 Tick 请求路径，随后在运动与碰撞处理后应用位置约束并清零速度；同一粒子匹配多条路径时最后一条生效。
生成器每个子发射器声明一条路径，作用范围由 `path.selector` 显式控制：默认 `All`，
或 `SignEquals` 通过 `signRef` 选择项目中已声明的 Sign；GPU 还支持 `CommandMask`，
通过 `commandMaskRefs` 勾选已声明的类别（任意一位匹配即生效）。控件与处理力的 Selector 共用声明，
不是独立输入整数。路径作用于当前父发射器内相同后端的粒子，
不再用出生卡片身份或卡片的 GPU sign 隐式限定；多条匹配路径仍按顺序以最后一条为准。
旧文档缺失 selector 时补为 All；旧数值 selector 优先迁移至同值声明，无同值声明时创建保值声明。
声明改名、改值后引用 ID 不变；失效引用阻止预览推进和导出，不回退为所有粒子。

死亡重生后的粒子使用实际 Sign / commandMask 匹配。比如父粒子使用 fire 标签，后继使用 smoke 标签，
路径目标选择 smoke，则父粒子保持普通运动，后继进入路径；选择 fire 则后继脱离路径。
CPU 导出在每 Tick 按 `data.sign` 判断，GPU 导出使用 `CParticleSelector.SignEquals`，
选择所有粒子时使用无条件 CPU 路径和 `CParticleSelector.All`。

控制点使用父发射器 / 粒子系统局部空间，手柄是相对锚点的偏移；严格路径不会重复加上子发射源的 `emitter.offset`。
轨迹周期单位为 Tick，取粒子年龄而非项目 Tick；周期小于等于零沿用寿命。
`PING_PONG` 的周期是完整往返。`HOLD` 不延长粒子寿命，`DISAPPEAR` 可以提前结束粒子。

支持的参数包括 LINEAR / BEZIER、开放 / 闭合、ONCE / LOOP / PING_PONG、ARC_LENGTH / PARAMETER、
环绕半径、初相位、正负角速度（rad/Tick）、NONE / BIRTH_POSITION / BIRTH_FRAME 出生偏移、
运动朝向、六个模型前向轴、CPU 自定义前向轴，以及绑定旋转和正缩放。
前端曲线求值复用 PointsBuilder 的三次 Bezier 函数；采样表、参考帧与 Float 图层精度适配权威 API。

## 接入范围

- `path.js`：模型默认值、校验、作用域互斥、API 采样适配、预设与 JSON 格式。
- `path-codegen.js`：Kotlin 构造参数、懒加载路径槽位、替换 / stop 时资源释放。
- `path-viewport.js`：Three.js 路径覆盖层、锚点和手柄、TransformControls、拖拽事务。
- `GeneratorPathInspector.vue`：路径 / 运动 / 锚点 / 预设上下文。
- `GeneratorPage.vue`：默认工作区为左侧对象、中间主视口、右侧独立编辑列；视图切换、播放和路径工具是覆盖 canvas 的浮动工具组，不占预览高度。
- `GeneratorDockPane.vue`：复用共享主题与本地 Lucide 图标，面板标题拖动、独立浮窗缩放、归位；两侧分隔条可拖动与键盘调宽，保存本机布局。
- `defaults.js`、`preview-simulation.js`、`codegen.js`：schema 14、预览与代码生成。
- 共享 PreviewCanvas 仅增加可选交互接口；预览随机上下文用于稳定出生采样，不替换全局 `Math.random`。

旧项目自动补充停用的路径配置。辅助线、路径编辑模式、对象选择和播放状态不进入 Kotlin 效果参数。
路径修改、预设替换和拖拽提交进入项目历史；空间拖动过程中只更新草稿，释放提交一次，Esc / 失焦 / 取消捕获回滚。
按用户要求移除了历史重演。路径几何、播放与环绕参数修改直接按存活粒子的当前年龄重排；
路径接管状态、粒子出生配置等其他效果修改从起点重新生成，保持原有播放 / 暂停状态及镜头。
只有播放、暂停和重播，没有单步或伪回退操作。
生命周期大小字段、同步选项和单通道曲线位于右侧“生命周期”分类，不再在窄列内堆叠多个曲线窗口。
左上使用“发射器 / 路径”视图切换，进入路径视图默认可移动锚点。左键空白处框选、Shift / Ctrl 加选，
选中点共同使用变换手柄；整体移动只平移锚点、不改变相对切线偏移，提交一次历史。
锚点列表及添加 / 删除按钮集中在左侧对象列，列表条目使用独立圆角与间距；右侧仅编辑所选锚点坐标和切线。
Insert 在左侧锚点列表或右侧锚点属性区域获得焦点且不在文本输入中时添加点；若与用户现有快捷键冲突，尝试 A，否则不注册。

## 互斥规则

- `mutedCommandIds` 保存对路径目标粒子的命令排除，不删除命令或参数。切换作用范围后按新目标检查冲突。
- CPU 使用相同 Sign 条件排除目标粒子，未匹配粒子继续执行原队列。
- GPU 按可生成粒子的实际 Sign 分范围提交，包含未开启普通出生的死亡后继模板及后继覆盖值；同 Sign 只提交一次。
- 全局启用不撤销已确认的范围排除；未确认的新冲突阻止预览推进与导出。
- 退出路径后显式恢复原命令；退出本身不静默丢弃排除记录。
- 导入、复制、撤销重做后的文档同样经过校验，不绕过 UI 限制。
- 指定 Sign 时处理力编辑区保持可用，不再因某条路径开启而锁住全部 CPU/GPU Command。
- 预览的运行、暂停路径刷新、死亡后继与导出使用同一作用范围；改变 selector 会重新模拟，几何编辑仍可原地刷新。
- 相同 Sign 可用于有意分组。GPU 动态 sign / commandMask、运行时 Source 选择器，以及范围拆分时同 Sign 对应不同 CommandMask 命中结果仍拒绝导出；Source ID 不是编辑器序号。

## 明确边界

1. **GPU Bezier 限制已解决。** 修正 API `shader/include/path_constraint.glsl` 为第一点 OUT（`+6`）、第二点 IN（`+3`），与 CPU 一致；编辑器已恢复真 Bezier 预览与导出。16 点折线转换仅为可选工具，不再强制。游戏必须使用包含此资源修正的 API 构建，更新网页不会修复旧游戏 jar。
2. 当前 API 的闭合 ARC_LENGTH 图层求值在末采样点夹取；PARAMETER 可以完整经过接缝。界面明确提示，网页遵循实际行为。
3. GPU 朝向跟随不支持 CUSTOM；关闭朝向跟随时此字段不阻止导出。
4. 绑定导出为 XYZ 欧拉旋转的 `R*S` 矩阵。当前 API 按矩阵行长度提取缩放，预览遵循相同语义；不支持反射、剪切、零缩放或任意原始矩阵。平移通过路径点编辑。
5. 锚点限制为 2–16，确保默认采样表适配 API 的槽位容量。圆环、螺旋预设为明确标注的分段三次曲线近似。
6. 橙色轨迹和黄色位置为以子发射源偏移作为出生位置的参考样本；粉色标记为实际存活粒子的位置，出生分布会产生不同的真实轨迹。
7. 不增加 plugin 兼容层，不修改独立 `legacy/bezier.html`。执行了隐藏 OpenGL 4.3 的真实 GPU dispatch，但未启动 Minecraft；游戏资源重载和 Iris 运行状态未验证。

文本预设名称、JSON 文件选择和二值 checkbox 使用原生语义控件作为规则允许的例外；数值、向量、折叠和下拉沿用共享控件与主题。

## 验证

在 `apps/web` 运行：

```powershell
npm test
npm run build
node tests/generate-path-kotlin-fixtures.mjs
```

在工具仓库根目录运行（Vite 使用 5175；可通过 `PATH_TEST_URL` 指定）：

```powershell
node apps/web/tests/generator-path-browser.cjs
node apps/web/tests/generator-workspace-browser.cjs
node apps/web/tests/generator-islands-browser.cjs
node apps/web/tests/generator-toolbar-theme-browser.cjs
```

在 API 仓库运行，不启动游戏：

```powershell
gradle --offline -I D:/CodeSources/web/CooParticlesAPITools/apps/web/tests/verify-path-export.gradle -PcooToolsExportDir=D:/CodeSources/web/CooParticlesAPITools/test-results/emitter-path/kotlin :common:verifyToolsPathParity
```

当前结果（工作树还包含其他并行改动）：

- Generator / 相机 / 项目保存相关测试：262/262 通过。最近完整回归 734/735，通过范围外的 PointsBuilder reference-guide 快捷键静态断言有一项失败，未修改该功能。
- 生产构建通过；保留已有大 bundle 和 legacy CSS 运行时解析警告。
- CPU / GPU / 混合发射器生成 Kotlin 对当前本地 API 编译通过。
- 4,752 次真实 CPU evaluator 对照通过，含 8 个预设、极短 / 退化路径、播放 / 进度 / 出生偏移 / 绑定组合；最大位置误差 `1.5039138621281478E-6`，并检查方向、回绕及姿态。
- Playwright：三列布局、窗口拖动 / 缩放 / 归位、canvas 铺满 / 工具组覆盖、生命周期大小编辑、框选多点移动、局部添加快捷键、互斥确认 / 取消 / 恢复、预设预览 / 取消 / CRUD / JSON、空间平面 / 三轴 / 切线拖动、镜像 / 精调 / 吸附、Esc / 失焦、单次撤销重做、VectorInput 同步、暂停保留镜头、即时路径更新、保存恢复、GPU Bezier / 可选近似 / 导出。
- API 路径与 compute 测试 41 项通过，其中新测试执行 288 次非对称 Bezier GPU / CPU 对照，覆盖开放 / 闭合、弧长 / 参数模式和三种出生偏移。修正测试夹具在销毁隐藏上下文前清理共享 GL 资源，避免跨用例失效句柄。
- 360 / 768 / 1024 / 1920 宽度截图及 canvas 像素检查；没有页面横向溢出。
- 岛屿布局：对象 / 视口 / 编辑区各自使用共享圆角材质，保留外边距及透明拖宽间隔；材质跟随拖出的窗口，不留重复背景。
- 视口工具岛屿使用 36px 高的紧凑布局及共享扁平半透明材质；能容纳时同一行，实际不足才排两行，不按固定偏移提前下移。极窄视口中单个工具组内部横向滚动，保持至多两行；1920px 默认三列布局下三组完整显示。背景不透明度在“设置 / 显示”调整，默认 72%，不影响文字、粒子配置及导出。
- 扁平浅色到四种玻璃深色切换同时检查主题标记与截图像素。WebGL canvas 保持透明，由 host 单独绘制主题背景，避免玻璃合成层保留浅色底；应用级主题变化也同步到 Emitter。
- 框选框使用容器局部坐标，修复滤镜祖先导致 `position: fixed` 与 client 坐标错位。新增框线四边与鼠标坐标对照，覆盖 DPR 1.5、深浅玻璃主题、浮动窗口、CSS scale / zoom、页面滚动及四种视口宽度。

浏览器测试使用隔离的 headless Edge，不读取或覆盖用户正在使用的项目数据。
截图、JSON、导出 Kotlin 和对照 fixture 位于 `test-results/emitter-path/`。
