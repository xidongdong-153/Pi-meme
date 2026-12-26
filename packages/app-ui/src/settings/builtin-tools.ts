export type BuiltinToolMeta = {
  id: string
  panelId: string
  name: string
  description: string
}

export const builtinTools: readonly BuiltinToolMeta[] = [
  {
    id: '@pi-meme/visualize',
    panelId: 'builtin:visualize',
    name: '可视化',
    description: '在会话右侧栏浏览和对比模型生成的图表与交互视图。',
  },
  {
    id: '@pi-meme/git',
    panelId: 'builtin:git',
    name: 'Git',
    description: '查看当前工作区的改动、差异与提交历史。',
  },
  {
    id: '@pi-meme/file-directory',
    panelId: 'builtin:files',
    name: '文件',
    description: '浏览项目文件，编辑代码并预览 Markdown 和图片。',
  },
  {
    id: '@pi-meme/terminal',
    panelId: 'builtin:terminal',
    name: '终端',
    description: '在当前会话目录中运行 shell，支持终端重连。',
  },
]
