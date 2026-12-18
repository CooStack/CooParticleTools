# Minecraft Java 1.21.1 资源预览

`MinecraftResourceBrowser` 接收工作区根目录和可选的 `kind`。点击“使用此资源”发出 `select` 事件，拖放以 `application/x-minecraft-resource` 传递同一份 `{ kind, id, state }` 数据。`browseOnly` 用于工作区只浏览的入口。工程保存资源 ID 与状态。本机客户端包位置由 Electron 单独保存。

`MinecraftPreview` 提供独立 Three 预览。接收 `workspaceRoot`、`kind`、`resourceId`、`state`，可选 `displayContext`、`itemPredicates`、`itemTint` 和 `glint`。已有 Three 场景调用 `createMinecraftObject(workspaceRoot, options)`，将返回的 `object` 加入场景，按需调用 `setTick(tick)` 更新动画纹理。一个方块宽为一个场景单位，模型坐标以方块中心为原点。调用方负责移除对象及调用 `dispose()`。共享几何的副本需要先移除，再释放模板。资源更换时 `minecraft-source-changed` 事件通知消费者重建。

## 默认资源检查

由 `minecraft-resources.test.mjs` 遍历 1.21.1 的 2,393 个方块和物品注册项。分别识别 1,585 个元素模型、605 个挤出物品模型、194 个专用路径与 9 个不显示模型的原版条目，验证默认模型与引用 PNG 可从本地官方 JAR 读取。注册项和默认状态来自固定版本的 PrismarineJS `minecraft-data`，Electron 的生成脚本可重新生成并逐字校验。

| 观察路径 | 已验证的样例 | 仍需的对照条件 |
| --- | --- | --- |
| 原版元素、状态和模型组合 | 原木、楼梯、墙上火把、栅栏、玻璃板、红石线 | 验证各朝向、UV 锁定方向、带权分布与邻接后的游戏画面 |
| 材质和透明 | 玻璃板、带动画纹理的岩浆、红石染色 | 原版生物群系染色、环境遮蔽、流体相邻高度和插帧需要世界状态 |
| 物品层和动作 | 钻石剑、皮革胸甲、弓蓄力模型选择、盾牌和三叉戟默认形态 | 物品的动画强度、视角、时间、物品谓词与附魔光效需按同一状态与游戏对照 |
| 专用默认模型 | 箱子、旗帜、床、告示牌、头颅、潜影盒、潮涌核心、饰纹陶罐与末地折跃门 | 自定义皮肤、文字、图案和陶片纹样依赖方块实体数据。箱盖、潜影盒、旗面、龙首和激活潮涌核心需要世界动画或信号。末地传送面与折跃门的静态预览有提示，原版的空间效果与光柱需要世界环境 |

Electron 界面测试使用官方 1.21.1 的 JAR 与简体中文资源对象。游戏内正反面、不同光照和世界动态效果仍待实测。
