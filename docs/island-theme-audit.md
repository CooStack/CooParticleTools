# 岛屿布局与运动朝向审查

日期：2026-09-19。基于当前本地工作树，保留原有及并行修改。

> 文中 Shader Builder 的验收记录仅反映当时的版本。该编辑器现已[归档](../legacy/shader-builder/README.md)，不再参与回归。

## 修复

- Emitter 属性区的页面规则将圆角、内边距清零，但玻璃主题的高优先级规则仍然绘制背景与边框，形成直角玻璃块。删除冲突覆盖，恢复共享属性面板的圆角、内边距与独立间距。
- Emitter 拖宽分隔槽保持透明，只有中间短手柄可见；玻璃主题不再将整个槽绘制成长条面板。
- 预览选择只更新路径选择，不自动改变右侧属性标签。左侧明确选择锚点仍进入锚点属性。
- 路径启用且开启运动朝向时，同步设置 `render.billboardMode = 'none'`。启用朝向和相机变化合并为一次撤销；关闭朝向不擅自恢复旧相机模式。
- 归一化同样执行相机同步，覆盖旧项目、导入、复制、历史恢复及导出；无效组合不会只在预览里偷偷纠正。相机选择器在路径接管姿态时禁用，并提供原因。
- CPU/GPU 本地示例均使用 `ParticleCameraOption.ROTATION` 配合 `faceMotion = true`，导出和预览遵循这一组合；未修改 API 源码。
- 工作台/插件导航与头部使用共享 surface 和圆角、独立外间距；项目条目改为有间隔的圆角项。
- Composition 属性范围标签与卡片编辑头部恢复共享圆角。
- PointsBuilder 工具栏、说明区及选择模式组使用独立圆角；窄屏属性标签不再逐字换行。
- Shader 接入现有共享岛屿样式，保留后处理浮动预览的原有布局。模型模式窄屏优先显示预览；面板内卡片不再被 flex 压缩裁断；操作按钮保持完整文字。

## 浏览器覆盖

实际使用浏览器控制逐页查看；自动化在隔离的 headless Edge 上复核，不覆盖用户项目。

| 入口 | 覆盖 |
| --- | --- |
| `/workbench` | 主页面、创建弹窗、应用首选项 |
| `/plugins` | 导航、页头及服务不可用状态；未验证真实插件数据 |
| `/generator` | 六个发射器属性分类、七个其他功能上下文、路径四个标签、设置 |
| `/pointsbuilder` | 主布局、参数/预设/实例/Kotlin 标签、设置 |
| `/composition` | 主布局、项目/卡片属性、代码页、设置 |
| `/composition-pointsbuilder` | 集成入口、主布局 |
| `/generator-pointsbuilder` | 集成入口、主布局 |
| `/shader-builder` | 模型布局、后处理视图、设置 |
| `/bezier` | 只读查看；依 AGENTS.md 不修改独立页面 |

八个受测入口覆盖 `light-1`、`glass-dark-blue`、`glass-light-neutral`，1920/390 宽度，共 48 个组合；主要设置弹窗另测 1600/390。其他玻璃深色通过 Emitter 主题切换测试覆盖。现有布局测试覆盖 360/768/1024/1200/1600 等中间尺寸。

检查可见表面的圆角、页面横向溢出、画布尺寸及实际像素。DOM 扫描剩余直角项为外层圆角裁切的 canvas host、卡片内部 header 和页面背景，不对代码层、数值拖值 rail、原生窗口按钮盲目加圆角。

## 结果

- `node --test --test-concurrency=1 apps/web/tests/*.test.mjs`：745/745 通过。
- 首次同时运行多组浏览器测试时，全量单测有一个 Composition 缓存计时断言失败；单独及串行全量重跑通过。未更改该范围外测试或实现。
- `npm run build`：通过，保留 bundle 大小及 legacy CSS 运行时解析提示。
- 以下七组浏览器脚本通过：
  - `application-islands-audit.browser.cjs`
  - `application-islands-subviews.browser.cjs`
  - `editor-islands.browser.cjs`
  - `generator-workspace-browser.cjs`
  - `generator-islands-browser.cjs`
  - `generator-toolbar-theme-browser.cjs`
  - `generator-path-browser.cjs`
- 运动朝向覆盖 CPU/GPU 预览、Kotlin 相机枚举、项目归一化、不相关发射器隔离、禁用路径、一次撤销/重做及相机控件禁用。
- 视口选择覆盖点选、框选不跳属性标签，以及继续移动、多选、撤销和重做。

截图及布局测量：`test-results/application-islands/`。原有 Emitter 行为截图：`test-results/emitter-path/`。

## 边界

未启动 Minecraft，未进行游戏内朝向/Iris 验证；本次未重跑 Kotlin 编译及 GPU dispatch。未操作 Electron 原生窗口，未检查所有可能的插件自定义页面和任意用户生成内容。没有修改独立 `legacy/bezier.html`，未新增 plugin 兼容层。
