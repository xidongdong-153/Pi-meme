---
version: 1
slug: "settings-dialog"
primary_target: "packages/app-ui/src/settings/settings-page.tsx"
related_targets: ["packages/config/src/ui/settings/theme-settings.tsx"]
---

## Scope

`Operate` 模式：覆盖在当前工作区之上的桌面/宽屏设置弹框（及左侧栏「插件」统一管理页），按「个人 / Agent / 系统」分组管理外观、主题、代码配色、字体、快捷键、模型服务商、权限沙箱、记忆、存储、远程连接与 Desktop 内置浏览器偏好。移动端全页化设置见 [mobile-web.md](mobile-web.md)。

## Direction & Layout Contract

- **非破坏式覆盖层**：设置弹框覆盖在当前工作区上，打开、切换分类与关闭均保留底层聊天草稿、滚动位置、导航历史与工具面板实例。宽屏左侧提供可搜索的分组分类导航，窄屏退为顶部选择分类。
- **标题常驻、按需过渡**：切换分类时直接呈现固定标题、静态说明与操作区域，仅对依赖异步读取的数据区域使用 `RevealContent` 或轻量淡入，避免整屏先空白再出现；平级分类不用左右滑动过渡。
- **外观与主题呈现**：支持明暗模式、6 套内置 UI 主题与用户/插件 JSON 主题、分模式 10 套代码高亮配色跨明暗混搭、本机字体枚举与字形选择、字号、对比度（`0–100`）、减少动态效果、可选「下雪限定」开关、透明侧栏与分栏/完整视图切换；代码配色与界面同明暗时保持透明底色兼容主题壁纸。
- **安全与能力分组**：权限默认值与沙箱说明直接反映所在 Host 实际探测结果；Desktop 独占项（如本机浏览器完整管理与加密密码子页、本机目录迁移、编辑器打开）在 Web 或远程连接中显式隐藏或仅展示不可用说明。
- **字阶与列宽契约（目标契约，详见 [DESIGN.md](../../DESIGN.md#typography)）**：桌面端统一消费 5 档 Chrome 字阶与 `h-8` 标准控件高度——设置弹框左目录分组头 `L0 (11px)`、导航项 `L2 (13px)`，右主区页头 `L4 (18px)` + `L1 (12px)` 说明、`SettingsGroup` 标题 `L3 (14.5px)`、`SettingsRow` 主文 `L2 (13px)` / 副文 `L1 (12px)`；独立一级功能页（定时任务、插件、资料空间）内容列宽居中收束在 `max-w-3xl`（宽表上限 `max-w-4xl`），顶部预留 `28–32px` 呼吸留白，空态轻量化（上距 `mt-10`、`L3` 标题 + `L1` 限宽 `max-w-md` 说明）。
- **间距契约（4px 阶梯，详见 [DESIGN.md](../../DESIGN.md#layout)）**：桌面主区外边距 `24px`（窄屏/移动 `16px`），大分区（`SettingsGroup` 间）`24px`，组内卡片间 `16px`，`SettingsGroup` 组头↔卡片 `8px`，卡片 `16px`、`SettingsRow` `16/12px`，行内标题↔副说明 `4px`、独立块头↔说明 `8px`、表单 `label↔control` `8px` / `control↔description` `4px`、目录导航图标↔文字 `8px`。主区外边距由滚动容器独占，子页不重复叠加外层 padding 或双层边框；搜索框采用 Flex 布局避让图标与清空钮，不随密度缩放塌陷。

## States & Guardrails

- **即时预览与落盘确认**：外观修改立即预览，仅在外观 Host 原子落盘确认后显示「已保存」；读取失败、保存失败与多端修订冲突保留未确认意图及重试入口，不用旧响应覆盖新预览。
- **离开与关闭守卫**：Desktop 关闭、退出、受控重载及存储维护前等待外观保存确认；存在未保存的文件、指令、浏览器或插件页改动时保留对应离开守卫。
- **键盘与焦点**：弹框打开时隔离底层交互，关闭后正确归还焦点；全局快捷键（如打开设置与快捷键手册）之外，弹窗与输入编辑区不抢占用户输入；所有可定制快捷键支持冲突拦截、取消绑定与恢复默认。
- **声明式主题边界**：用户与插件主题仅允许纯 JSON 与包内静态素材，拒绝任意 CSS 或 JS；读取主题失败时运行时回退内置主题并保留用户已选 ID 与字体覆写。

## Source Authorities

- **产品与设计契约**：[PRODUCT.md](../../PRODUCT.md)、[DESIGN.md](../../DESIGN.md)
- **配置与交互文档**：[docs/configuration.md](../../docs/configuration.md)、[docs/ui-experience.md](../../docs/ui-experience.md)、[docs/plugins.md](../../docs/plugins.md)、[docs/browser.md](../../docs/browser.md)
- **相关源码**：`packages/app-ui/src/shortcuts/shortcut-settings.tsx`、`packages/config/src/ui/models/model-config/model-config-settings.tsx`、`packages/agent-capabilities/src/ui/permissions/permissions-settings.tsx`、`packages/app-ui/src/settings/plugin-page.tsx`
