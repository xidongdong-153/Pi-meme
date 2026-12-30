import { useMemo, useState } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import type { DailyTokenUsage } from '@pi-meme/contracts/usage'
import { settingsCardClassName } from '@pi-meme/ui/components/settings'
import { cn } from '@pi-meme/ui/lib/utils'
import {
  activityCells,
  availableYears,
  compactTokens,
  parseDate,
  type ActivityCell,
  type ActivityPeriod,
} from './usage-chart-model'

const colors = ['bg-secondary', 'bg-blue-900', 'bg-blue-700', 'bg-blue-500', 'bg-blue-300']
const modes = [
  { id: 'day', label: '每天' },
  { id: 'week', label: '每周' },
  { id: 'month', label: '每月' },
] as const

function displayDate(value: string, includeYear = true): string {
  const date = parseDate(value)
  const day = `${date.getMonth() + 1}月${date.getDate()}日`
  return includeYear ? `${date.getFullYear()}年${day}` : day
}

function cellDateLabel(cell: ActivityCell, period: ActivityPeriod): string {
  if (period === 'month') {
    const date = parseDate(cell.date)
    return `${date.getFullYear()}年${date.getMonth() + 1}月`
  }
  const start = displayDate(cell.date)
  return period === 'week' ? `${start} – ${displayDate(cell.endDate, false)}` : start
}

function cellUsageLabel(cell: ActivityCell): string {
  return cell.isFuture ? '尚未到达' : `${cell.tokens.toLocaleString('zh-CN')} Token`
}

export function TokenActivity({ daily, today }: { daily: DailyTokenUsage[]; today: string }) {
  const years = useMemo(() => availableYears(daily, today), [daily, today])
  const currentYear = years[years.length - 1]
  const [selectedYear, setSelectedYear] = useState(currentYear)
  const year = years.includes(selectedYear) ? selectedYear : currentYear
  const yearIndex = years.indexOf(year)

  const [period, setPeriod] = useState<ActivityPeriod>('day')
  const [selectedDate, setSelectedDate] = useState<string>()
  const cells = useMemo(() => activityCells(daily, year, period, today), [daily, year, period, today])
  const maximum = Math.max(0, ...cells.map((cell) => cell.tokens))
  const total = cells.reduce((sum, cell) => sum + cell.tokens, 0)
  const activeCell = cells.find((cell) => cell.inRange && cell.date === selectedDate)
  const isDay = period === 'day'
  const isMonth = period === 'month'
  const columns = period === 'day' ? cells.length / 7 : cells.length

  const months = useMemo(() => {
    if (period === 'month') {
      return Array.from({ length: 12 }, (_, index) => ({ index, label: `${index + 1}月` }))
    }
    if (period === 'day') {
      return cells.flatMap((cell, index) => {
        if (!cell.inRange) return []
        const date = parseDate(cell.date)
        if (date.getDate() !== 1) return []
        return [{ index: Math.floor(index / 7), label: `${date.getMonth() + 1}月` }]
      })
    }
    return Array.from({ length: 12 }, (_, month) => {
      const firstDay = `${year}-${String(month + 1).padStart(2, '0')}-01`
      const index = cells.findIndex((cell) => cell.date <= firstDay && cell.endDate >= firstDay)
      return { index: index >= 0 ? index : 0, label: `${month + 1}月` }
    })
  }, [cells, period, year])

  return (
    <section
      aria-label="Token 活动"
      className={cn(settingsCardClassName, '@container/activity flex flex-col gap-4 divide-y-0 p-4')}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex shrink-0 items-center gap-1" role="group" aria-label="统计年份">
          <button
            type="button"
            aria-label="上一年"
            disabled={yearIndex <= 0}
            onClick={() => {
              setSelectedDate(undefined)
              setSelectedYear(years[yearIndex - 1])
            }}
            className="grid size-7 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-35"
          >
            <ChevronLeft className="size-3.5" />
          </button>
          <span className="min-w-[3.75rem] text-center text-xs font-medium tabular-nums whitespace-nowrap">
            {year}年
          </span>
          <button
            type="button"
            aria-label="下一年"
            disabled={yearIndex >= years.length - 1}
            onClick={() => {
              setSelectedDate(undefined)
              setSelectedYear(years[yearIndex + 1])
            }}
            className="grid size-7 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-35"
          >
            <ChevronRight className="size-3.5" />
          </button>
        </div>
        <div
          role="group"
          aria-label="活动统计周期"
          className="flex shrink-0 flex-nowrap gap-1 rounded-lg bg-secondary/50 p-1"
        >
          {modes.map((mode) => (
            <button
              key={mode.id}
              type="button"
              aria-pressed={period === mode.id}
              onClick={() => {
                if (mode.id === period) return
                setSelectedDate(undefined)
                setPeriod(mode.id)
              }}
              className={`whitespace-nowrap rounded-md px-3 py-1 text-xs transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring ${period === mode.id ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'}`}
            >
              {mode.label}
            </button>
          ))}
        </div>
      </div>

      <div className="overflow-x-auto pb-1" tabIndex={0} aria-label="Token 活动图">
        <div className="w-full min-w-[360px]">
          <div
            role="group"
            aria-label={isDay ? '每日 Token 热力图' : isMonth ? '每月 Token 柱状图' : '每周 Token 柱状图'}
            className={
              isDay
                ? 'grid grid-flow-col grid-rows-7 gap-[1px] @min-[520px]/activity:gap-[2px]'
                : isMonth
                  ? 'grid h-40 items-end gap-1 border-b border-border/60 @min-[480px]/activity:gap-2'
                  : 'grid h-36 items-end gap-[1px] border-b border-border/60 @min-[520px]/activity:gap-[2px]'
            }
            style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}
          >
            {cells.map((cell) => {
              if (!cell.inRange) return <span key={cell.date} aria-hidden="true" className="aspect-square" />
              const ratio = maximum > 0 ? cell.tokens / maximum : 0
              const fill = isDay
                ? colors[Math.ceil(ratio * 4)]
                : cell.tokens > 0
                  ? 'bg-blue-500 group-hover:bg-blue-400'
                  : 'bg-secondary'
              const color = cell.isFuture ? 'bg-secondary/35' : fill
              const selected = activeCell?.date === cell.date
              return (
                <button
                  key={cell.date}
                  type="button"
                  aria-label={`${cellDateLabel(cell, period)}，${cellUsageLabel(cell)}`}
                  aria-pressed={selected}
                  onClick={() => setSelectedDate(cell.date)}
                  className={cn(
                    'group relative w-full cursor-pointer focus-visible:z-10 focus-visible:outline-2 focus-visible:outline-ring',
                    isDay ? 'aspect-square rounded-[2px]' : 'flex h-full min-w-0 flex-col items-center rounded-t-sm',
                    isDay ? color : '',
                    selected ? 'z-10 outline-1 outline-offset-1 outline-ring' : '',
                  )}
                >
                  {isDay ? null : (
                    <>
                      {isMonth ? (
                        <span className="hidden h-3.5 text-[10px] leading-none text-muted-foreground tabular-nums whitespace-nowrap @min-[480px]/activity:inline">
                          {!cell.isFuture && cell.tokens > 0 ? compactTokens(cell.tokens) : ''}
                        </span>
                      ) : null}
                      <span className="flex w-full flex-1 items-end">
                        <span
                          className={cn('w-full rounded-t-sm transition-colors', color)}
                          style={{ height: ratio > 0 ? `${Math.max(4, ratio * 100)}%` : '3px' }}
                        />
                      </span>
                    </>
                  )}
                </button>
              )
            })}
          </div>

          <div
            className={cn(
              'mt-2 grid text-chrome-xs text-muted-foreground',
              period === 'month' ? 'grid-cols-12 gap-1 text-center @min-[480px]/activity:gap-2' : '',
            )}
            style={period === 'month' ? undefined : { gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}
          >
            {months.map((month, idx) => {
              const nextIndex = idx < months.length - 1 ? months[idx + 1].index : columns
              const span = Math.max(1, nextIndex - month.index)
              return (
                <span
                  key={month.label}
                  className={cn(
                    'whitespace-nowrap',
                    period !== 'month' && columns - month.index < 3 ? 'justify-self-end' : '',
                  )}
                  style={period === 'month' ? undefined : { gridColumn: `${month.index + 1} / span ${span}` }}
                >
                  {month.label}
                </span>
              )
            })}
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-chrome-xs text-muted-foreground">
        <div className="flex flex-wrap gap-x-3 gap-y-1 tabular-nums">
          <span>{total ? `${year}年累计 ${total.toLocaleString('zh-CN')} Token` : `${year}年暂无 Token 活动`}</span>
          <span role="status" className="text-foreground">
            {activeCell ? `${cellDateLabel(activeCell, period)} · ${cellUsageLabel(activeCell)}` : ''}
          </span>
        </div>
        {period === 'day' && (
          <div aria-label="用量颜色从少到多" className="flex shrink-0 items-center gap-1 whitespace-nowrap">
            <span className="mr-1">少</span>
            {colors.map((color) => (
              <span key={color} className={`size-2.5 rounded-[2px] ${color}`} />
            ))}
            <span className="ml-1">多</span>
          </div>
        )}
      </div>
    </section>
  )
}
