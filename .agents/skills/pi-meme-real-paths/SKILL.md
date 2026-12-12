---
name: pi-meme-real-paths
description: 查阅或执行 Pi meme 真路径验收，覆盖聊天、文件与侧聊、技能、Plan、Swarm、界面复拍和存储与导入反例。
---

# Pi meme 真路径验收

只问步骤时只读资料。执行限已授权范围，依仓库 `docs/testing.md` 由未参建者独立验收，禁止增改测试或守门脚本。完整验收按派工说明核对前提，先[复拍与审查](references/review.md)，另开隔离环境走完[五条路径](references/paths.md)及两组反例。单项只走相关路径并主动找反例。

## 启动

按 `docs/getting-started.md` 在仓库根启动。一个物理数据根只开一个 Host。给 `pnpm start:server` 指定专用 `PI_MEME_HOME` 和空闲 `PI_MEME_PORT`，给 `pnpm start:web` 指定对应 `PI_MEME_HOST_URL`，打开 `127.0.0.1:3181`。统一入口 `pnpm start` 改用 `PI_MEME_DEV_HOME`、`PI_MEME_DEV_PORT`。

本机直连与 Web 代理的 `GET /api/status` 均应返回 200，`product=pi-meme`，`dataRoot` 为指定物理绝对路径，`owner` 符合管理方，非空 `hostId`、`instanceId` 一致。页面认证须为同一 Host。身份不符停写，只停自管服务。

## 逐项记录

- **状态**　已验通过、验收未通过或未验。缺环境或证据写明缺口。
- **Oracle**　平台与 Host、入口、对象 ID、操作、预期、所见、回读结果及脱敏证据路径。
- **Hacker**　独立验收人、反例输入、预期和所见。保留失败输出，修复后由原验收人复走。
