# UI 编辑器规则

## 自定义控件

- 新增或修改 Emitter、Composition、PointsBuilder 的编辑界面时，必须使用项目提供的自定义控件：`NumericInput`、`VectorInput`、`CollapsibleCard`，以及 shared `custom-select`。
- 业务页面不得新增可见的原生 HTML `<select>` 或 `<input type="number">`。Vue 数值字段必须使用 `NumericInput`/`VectorInput`；选择字段必须接入 shared `custom-select`，不得依赖操作系统原生下拉面板。
- 原生 `<input>`/`<select>` 只能作为自定义组件内部的语义、值同步和无脚本回退契约存在，不得成为最终可见或可直接交互的控件。
- 纯文本、文件选择、颜色选择、复选框等尚无共享封装的原生控件只允许作为明确例外；新增例外时必须说明原因，并沿用共享主题变量。
- legacy 页面保留原生 `<select>`/input 时，必须加上项目约定的标记并由 shared custom-select 或 numeric enhancer 接管视觉和交互；不得为单个 legacy 页面再实现一套控件。
- 自定义控件必须保留现有的 `value`、`input`、`change`、`v-model` 和 legacy 事件契约，不得只替换外观而破坏数据流。
- 数值输入的正文区域只负责编辑和框选；只有右侧窄 rail 可以执行垂直 numeric scrubbing。单击 rail 不得改变数值，表达式、变量和空值必须禁用拖拽。

## 布局与主题

- Vec3、RelativeLocation、Vector3f 和法线轴统一使用横向三列布局；只有容器宽度确实不足时才降级为单列。
- 卡片、面板、div、span 和输入控件沿用共享主题的圆角、间距、边框和 Liquid Glass 材质变量，不在单个页面重新发明一套半径或颜色。
- 展开/折叠控件使用 `CollapsibleCard` 或现有折叠骨架，并保留键盘和 reduced-motion 行为。

## 范围

- 本仓库的 UI 修改不包含 `apps/web/public/legacy/bezier.html`，除非用户单独提出要求。
