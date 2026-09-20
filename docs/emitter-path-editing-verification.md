# Emitter 路径编辑增量验证

日期：2026-09-19。基于当前本地工作树，保留用户和其他任务的修改。

## 实现范围

- 初始相位与角速度采用 `[单位选择框] [输入框]`，分别支持 rad/deg 和 rad/Tick、deg/Tick。切换单位只改变显示，不触发历史记录；存储、变量及 API 参数使用弧度。
- 路径周期、半径、相位、角速度可绑定 Double 变量；锚点位置与入/出手柄可绑定 Vec3 变量。声明时使用当前值作为变量初值。点坐标保留为默认数据，预览每 Tick 使用运行时变量值，不将运行时轨迹写回项目。
- 导出在 `doTick` 更新变量后读取绑定坐标，比较控制点列表，仅在变化时调用 `CParticlePathDefinition.setPoints()`。沿用同一个有效槽位；不是伪造 lambda 点供应器，也不因变量每 Tick 更新而释放/重建槽位。
- 绑定字段禁止在视口直接覆盖运行时值；同一锚点上没有绑定的手柄仍可独立拖动。数值属性区编辑默认值时同步所绑定变量的初值。更改初值沿用编辑器的从头预览逻辑，运行时 doTick 更新不重演。
- 增删锚点同步重排变量绑定索引，不覆盖变量初值；预设取消不改数据，替换清除原路径绑定且与几何一起撤销。项目级变量声明保留，不删除可能被其他功能使用的变量。
- 新锚点复用 PointsBuilder 的 `splitCubicAtHalf`，在静态 Bezier 段中插入时保持几何形状。末端追加生成双侧切线。零长度手柄保留原数据，可从“入手柄/出手柄”入口选中后拉出。
- Ctrl 默认吸附 0.1，Shift 默认 0.01，组合时 Shift 优先；设置可修改并随项目和设置 JSON 保存。先按修饰键再抓点与拖动中按键均支持。修饰键单击保持多选语义。
- 修复 shared custom-select 隐藏语义控件被业务样式撑大所产生的虚假滚动。工具条使用紧凑图标按钮，真实空间不足时折行。
- Electron 主窗口使用自定义最小化、最大化/还原和关闭按钮。IPC 只操作请求来源窗口，关闭仍使用 `close()` 及原有未保存确认流程。

## 验证入口

- 浏览器：`http://127.0.0.1:5175/generator`。
- Web 全量：`node --test --test-concurrency=1 apps/web/tests/*.test.mjs`，749 项通过。
- Electron 单测：`node --test apps/electron/tests/*.test.js`，38 项通过，1 项 Windows 文件符号链接权限测试跳过。
- 真实独立 Electron：`node apps/electron/tests/window-controls.browser.cjs`。使用临时用户目录，不重启用户已有实例；确认最大化、还原、最小化、空菜单显示按钮和可取消关闭。
- 浏览器交互：`generator-path-editing-browser.cjs`、`generator-path-browser.cjs`、`generator-workspace-browser.cjs`、`generator-islands-browser.cjs`、`generator-toolbar-theme-browser.cjs`。
- 覆盖 390/768/960/1100/1280/1400/1600/1920 宽度、单位换算、工具条真实尺寸、玻璃主题切换、实际画布像素、平面及三轴拖动、双手柄、Ctrl/Shift、取消、历史、变量运行时运动与项目恢复。
- Kotlin：生成 CPU/GPU/混合静态及动态样例，使用本地 API 仓库的 `:common:compileTestKotlin` 与 `:common:verifyToolsPathParity` 验证。4752 组采样最大位置误差约 `1.504e-6`；另验证 20 次真实 `setPoints()` 调用、修订号递增和图层重新采样。
- 生产构建通过；保留已有 legacy CSS 运行时解析及大 bundle 提示。

截图与样例：`test-results/emitter-path/`。Web 全量日志：`test-results/path-editing-web-tests.log`。

## 边界

- 未启动 Minecraft；游戏内 GPU dispatch、图层上传时序、联网同步及 Iris 渲染仍待游戏内验证。
- 动态点按项目 Tick 更新，实际游戏中在 API 图层同步后生效，不承诺鼠标事件到 GPU 的即时上传。
- 自定义预设保存路径默认几何与参数，不打包项目变量声明和 doTick 脚本；项目 JSON 保留全部绑定和变量。
- 单位选项是编辑器显示状态，不改变项目的弧度存储约定。
- Electron 无原生边框需要完整退出并重新启动桌面程序才能生效，仅刷新页面无法修改现有窗口的创建参数。
- 未修改独立 `apps/web/public/legacy/bezier.html`，未修改 API 仓库源码，没有新增 plugin 兼容层。
