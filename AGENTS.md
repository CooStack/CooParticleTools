# CooParticlesAPITools 项目规则

适用于全仓库和所有参与者。**上一版被认可，表示可以回退，不表示下一版必须沿用其架构、交互或代码风格。** 旧实现用来查行为和依赖，不是规范。新需求可以替换旧设计；不能借此擅自破坏数据或改变无关行为。

## 动手前

1. 所有代码任务先读[代码规范](docs/standards/code-style.md)，涉及界面再读[UI 规范](docs/standards/ui-design.md)。本页的控件硬约束同样适用于所有编辑器与桌面工作区。
2. 按任务阅读[展示素材 D1–D5](docs/requirements/display-entity.md)、[动画编排 A1–A5](docs/requirements/animation.md)、[原版渲染与多版本 R1–R4](docs/requirements/minecraft-renderer.md)。需求是目标，不是现成功能或批量开发授权。示例不限制对象类型、数量和场景。明确的新决定优先，变更时同步对应文档，不暗改验收标准。
3. 明确本次目标、修改范围、复用入口和可观察的验收结果。查调用方、已有测试、未提交修改。并行开发先约定写入范围和共享接口，由一人整合公共文件。不要覆盖他人修改或另起一套平行实现。

## 开发与交付

- 新前端业务用 TypeScript、Vue 组合式 API。先找已有能力，再决定复用或替换。禁止照抄过度防御、吞错、重复数据源和无依据的抽象。默认不引入依赖、不顺带迁移整页。
- 外部输入在边界校验，内部信任已确认的数据。不得用静默默认值掩盖损坏。修改保存格式、公共接口、快捷键或导出语义前说明影响和迁移办法。
- 清理旧代码先证明无依赖或替代行为等价，按模块分批验证。不得通过删除测试、关闭检查、全仓格式化或顺手清理用户文件来完成任务。
- 交付前审查完整改动，说明实际变更、验收结果、未验证项和遗留风险。涉及 UI 要实际操作；只编译不代表交互、游戏渲染或导出已通过。规范例外必须说明具体原因、范围和验证方式。

## 自定义控件

- 新增或修改编辑界面时，必须使用项目提供的自定义控件：`NumericInput`、`VectorInput`、`CollapsibleCard`，以及 shared `custom-select`。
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
