import { permissionPresets, type PermissionPreset } from '@pi-meme/contracts/permissions'

const descriptions = {
  'read-only': {
    label: '仅只读',
    description: '严格只读审计：仅允许沙箱内只读操作，禁止修改本地文件及加载 MCP 与外部代码插件。',
  },
  review: {
    label: '请求审查',
    description: '默认模式：沙箱内安全工作区操作自动放行，破坏性/越界/外发操作与 MCP 调用需要人工审查。',
  },
  turbo: {
    label: '极速',
    description: '关闭 OS 沙箱并放行普通操作与外部插件，仅保留硬红线、显式拒绝与浏览器上传确认。',
  },
} satisfies Record<PermissionPreset, { label: string; description: string }>

export const permissionPresetChoices = permissionPresets.map((preset) => ({ preset, ...descriptions[preset] }))
