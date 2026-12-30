import { permissionPresets, type PermissionPreset } from '@pi-meme/contracts/permissions'

const descriptions = {
  review: {
    label: '请求审查',
    shortLabel: '请求审查',
    description: '沙箱内运行，敏感操作前先询问。',
  },
  auto: {
    label: '自动',
    shortLabel: '自动',
    description: '自动放行安全操作，高风险询问。',
  },
  turbo: {
    label: '完全权限',
    shortLabel: '完全权限',
    description: '无限制执行，显式规则仍生效。',
  },
} satisfies Record<PermissionPreset, { label: string; shortLabel: string; description: string }>

export const permissionPresetChoices = permissionPresets.map((preset) => ({ preset, ...descriptions[preset] }))
