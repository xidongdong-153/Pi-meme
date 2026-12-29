import { permissionPresets, type PermissionPreset } from '@pi-meme/contracts/permissions'

const descriptions = {
  review: {
    label: '请求审查',
    shortLabel: '请求审查',
    description: '在沙箱中运行工作区操作；越界访问、外发命令、MCP 与敏感操作先询问。',
  },
  auto: {
    label: '自动',
    shortLabel: '自动',
    description: '在沙箱中运行；安全可逆操作自动放行，高风险、不可逆与敏感改动仍询问。',
  },
  turbo: {
    label: '完全权限',
    shortLabel: '完全权限',
    description: '关闭沙箱，默认直接执行；显式拒绝/询问规则与上传保护仍生效。',
  },
} satisfies Record<PermissionPreset, { label: string; shortLabel: string; description: string }>

export const permissionPresetChoices = permissionPresets.map((preset) => ({ preset, ...descriptions[preset] }))
