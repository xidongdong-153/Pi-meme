# 独立复核

## 复拍与审查

用 `ego-browser` 复拍并走真实路径。按 `out/screenshots/baseline/README.md` 核对提交、项目、平台、视口、DPR、缩放、字体、主题、指针和每屏状态。用 `shasum -a 256 -c out/screenshots/baseline/SHA256SUMS` 核实原图。加数据前等页面稳定，同名另存 `out/screenshots/candidate/`，逐屏记录差异。禁覆盖、注入样式、遮挡或美化。缺基线记未验，未经批准的视觉变化直接判验收未通过。

保存 `git diff "$BASE" --`（BASE 为基线 SHA）及 `git status --short --untracked-files=all`，查暂存、未暂存、增删移动，逐个读新增文件。审所有 `.css` 和任意文件中的样式属性、className、Tailwind、主题、布局、DOM、文案、动画。UI 最终零差异。按派工清单复演真实违例及合法对照，记录命令、行列、诊断、改法和退出码，逐项恢复接手时字节并复跑。抽查旧接口残留与被删条款的强制依据。

## 反例一 · 数据根

- 基线版本在新根创建具名项目、两条会话、计划和编号帖。记下身份、标记和 `runtime/storage.json` 的 v3 版本。停管理 Host，候选版本从同一物理路径启动。`hostId` 应延续、`instanceId` 应更换。复读原聊天、计划、帖子，追加消息刷新只见一条。
- 另建临时根，顶层 `storage.json` 含 `format=pi-meme-data`、数字 `version=2` 和字符串 `createdAt`、`updatedAt`。候选应在加锁前拒开。记录布局错误、退出码，核对目录清单及 SHA-256 不变。勿改真实数据。

## 反例二 · 技能替换

从路径 3 的 `resources:catalog` 取「我的」`import-check` 的 ID 和完整修订 R0。页面无多文件替换控件。沿用登录窗口 `POST /api/rpc` 的 Host 和客户端身份，每次换新 `requestId`。手动发 `resources:import`，`args` 为 `[input, cwd]`。

1. `input` 只含 `files` 和 `replace`。前者用两个 `{path, content}` 提供同名技能的 `SKILL.md` 与 `references/marker.md`，后者填 `{id, revision}` 指向 R0。查 `result.items` 同一 ID 修订变为 R1，重开核对正文及引用新标记。
2. 仍用 R0，换另一标记重发。`error.message` 应为「资源已变化，请重新读取目录」。回读仍为 R1 和首次更新的标记。
