# Manifest 清单

`package.json` 使用 `"type": "module"`，通过 `piMeme` 字段声明插件元数据、代码入口和资源。至少声明 `piMeme.entry` 或一项非空 `piMeme.resources`（`themes` / `skills` / `assets`）。

## 字段说明

| 字段                      | 类型       | 必填 | 说明                                                                        |
| ------------------------- | ---------- | ---- | --------------------------------------------------------------------------- |
| `name`                    | `string`   | 是   | 合法 npm 包名，作为插件 `id`                                                |
| `version`                 | `string`   | 是   | 语义版本号（SemVer）                                                        |
| `description`             | `string`   | 否   | 插件说明                                                                    |
| `piMeme.name`             | `string`   | 否   | 显示名称，默认回退到 `name`                                                 |
| `piMeme.description`      | `string`   | 否   | 显示描述，默认回退到 `description`                                          |
| `piMeme.entry`            | `string`   | 否   | 代码入口，必须是包内相对路径的 `.ts`/`.mts`/`.js`/`.mjs`/`.cjs` 文件        |
| `piMeme.strictHeadless`   | `boolean`  | 否   | 默认 `false`。设为 `true` 时，调用被动终端 TUI 注册方法将在加载阶段直接报错 |
| `piMeme.resources.themes` | `string[]` | 否   | 主题 JSON 文件相对路径（单文件 ≤ 2 MiB）                                    |
| `piMeme.resources.skills` | `string[]` | 否   | 技能 `.md` 文件或包含 `SKILL.md` 的目录相对路径（单文件 ≤ 2 MiB）           |
| `piMeme.resources.assets` | `string[]` | 否   | 静态资源文件或目录相对路径（单文件 ≤ 16 MiB）                               |

所有路径禁止绝对路径、`..`、`.`、通配符（`*?#[]{}:%`）、控制字符和软链接；数组内禁止重复项。校验逻辑见 [manifest.ts](../../../../plugins/core/src/runtime/manifest.ts)。

## Headless 代码插件示例

```json
{
  "name": "@example/my-plugin",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "description": "提供自定义工具与命令。",
  "piMeme": {
    "name": "示例插件",
    "entry": "src/plugin.ts",
    "strictHeadless": false
  }
}
```

## 声明式资源插件示例

```json
{
  "name": "@example/my-theme",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "description": "深色配色、背景图片与自定义字体。",
  "piMeme": {
    "name": "自定义主题",
    "resources": {
      "themes": ["themes/my-theme.json"],
      "assets": ["assets/background.png"]
    }
  }
}
```
