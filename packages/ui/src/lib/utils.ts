import { clsx, type ClassValue } from 'clsx'
import { extendTailwindMerge } from 'tailwind-merge'

const twMerge = extendTailwindMerge({
  extend: {
    classGroups: {
      'font-size': [{ text: ['chrome-page', 'chrome-title', 'chrome-base', 'chrome-sm', 'chrome-xs'] }],
    },
  },
})

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

export function formatPercent(fraction: number): string {
  const percent = Math.round(fraction * 100)
  if (percent === 0 && fraction > 0) {
    return '<1%'
  }
  if (percent === 100 && fraction !== 1) {
    return fraction < 1 ? '>99%' : '>100%'
  }
  return `${percent}%`
}

export function describeCapacityUsage(used: number, limit: number | undefined, estimated: boolean) {
  const capacity = typeof limit === 'number' && Number.isFinite(limit) && limit > 0 ? limit : undefined
  const fill = capacity === undefined ? undefined : used / capacity
  const estimateAtLimit = estimated && fill !== undefined && fill >= 1
  const label =
    fill === undefined
      ? '容量未知'
      : estimateAtLimit
        ? '估算达上限'
        : `${estimated ? '估算 ' : ''}${formatPercent(fill)}`
  return { capacity, fill, estimateAtLimit, label }
}
