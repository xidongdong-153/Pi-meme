# v0.1.14

内置浏览器的 Agent 能力继续扩展。新增阅读模式，browser.read 传 mode: "article" 时把网页正文读成 Markdown，保留标题、链接、列表、代码块、表格和图片替代文字，也可用 root 指定正文范围。scope: "full" 改为读取当前已挂载的 DOM，滚动后才挂载正文的站点可用 coverage.next 继续读取。树模式保留表头、行和单元格，打开的弹层在树中只出现一次。

等待与回执统一。单独等待、操作内的 waitFor 和 browser.batch 共用同一份 condition，browser.waitFor 默认 10 秒、上限 45 秒，旧写法继续可用。请求 readAfter 时默认观察 DOM 安静间隔、可见的有限动画和已捕获的数据请求，并用 settle 报告是否稳定。documentProgress 报告导航阶段，contentState 与 contentSignals 描述采样时的加载迹象；visible 接受首屏之外已渲染的目标，选择器新增 attached 与 detached。

新增 browser.scrollIntoView 和 browser.closeOverlay。点击被固定栏遮挡时，错误回执里的 blocker 与 positionedAncestor 指出实际命中的元素，滚入视口后可重试；弹层可按 ID 关闭并核对最终状态。截图默认按 1:1 CSS 像素截取视口或目标的可见部分，fullPage 和 fullElement 分别截取整页与完整元素矩形并保留滚动位置；后台截图改用当前合成帧并对齐视口坐标。macOS 上可用触控板双指捏合缩放网页。

网页工具卡片改用操作摘要作为标题，等待结果显示为已满足、超时或中断，只返回结果的截图调用不再强行展开原始回执。browser.extract 的字段支持子选择器或 {css, attr, all}，结果附 fieldDiagnostics 统计未匹配和空值。

注意：browser.read 的树模式改为在 tree 字段提供弹层正文，仍需要 overlays[].text 的调用请改传 format: "json"。
