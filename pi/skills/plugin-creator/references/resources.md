# 主题、包内技能和资源

仅声明实际存在的包内相对路径，不使用绝对路径、`..`、`.`、通配符或软链接。`resources.skills`、`resources.themes`、`resources.assets` 中的目录会递归校验与打包；不要把工程根或含凭据的目录声明为资源。

## 包内技能

- 可声明 `.md` 文件或包含 `SKILL.md` 的目录，单文件上限 `2 MiB`。
- 名称、描述、脚本与引用文件需完整，不要留下占位符。
- 模板见 [assets/templates/skill.md.template](../assets/templates/skill.md.template)。

## 结构化主题

纯主题插件只需 `package.json`、主题 JSON 和实际需要的图片，无需 `piMeme.entry`。基础模板见 [assets/templates/theme.json](../assets/templates/theme.json)。

- 主题文件必须为 `.json` 对象，单文件上限 `2 MiB`。
- 至少设置 `id`、`name`、`appearance`、`colors` 和 `fonts`。`colors` 包含 `background`、`surface`、`elevated`、`text`、`muted`、`border`、`accent`、`accentText`、`success`、`error`。`fonts` 设置 `ui`、`code`。
- 主题不执行 JavaScript 或任意 CSS。
- 背景图片须放入 `resources.assets`；单静态资源文件上限 `16 MiB`。

## 校验与打包

`.pim` 是应用专用格式（gzip 压缩的 JSON 归档，格式标识 `pi-meme-plugin`），解压后总大小上限 `32 MiB`，不包含 `node_modules` 或隐藏文件。使用轻量 CLI：

```bash
pnpm exec tsx plugins/core/src/cli/main.ts validate <插件目录>
pnpm exec tsx plugins/core/src/cli/main.ts pack <插件目录> <输出.pim路径>
```
