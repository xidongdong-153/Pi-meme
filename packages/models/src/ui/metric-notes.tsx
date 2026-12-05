export const metricLabels = {
  context: '上下文已用',
  tps: 'TPS',
  ttft: '首响应 TTFT',
  elapsed: '总耗时',
}

const contextNote = {
  label: metricLabels.context,
  description: '主请求的输入占用。压缩完成后按当前保留上下文估算，下一次主请求时更新。容量来自模型目录。',
}
const generationNotes = [
  {
    label: metricLabels.tps,
    description:
      '本次运行每秒生成的输出 token。包含首响应等待与模型思考，排除工具执行时间。多次模型请求合并计算。≈ 表示流式估算，收到实际用量后校准。',
  },
  {
    label: metricLabels.ttft,
    description: '从模型请求开始到首段正文、思考或工具调用增量的等待时间。本次运行显示首次有效响应的 TTFT。',
  },
  {
    label: metricLabels.elapsed,
    description: '本次运行开始至结束的总时长，包含模型生成、等待和工具执行时间。',
  },
]

export function MetricNotes({ showGeneration }: { showGeneration: boolean }) {
  const notes = showGeneration ? [contextNote, ...generationNotes] : [contextNote]
  return (
    <details className="border-t border-border/70 pt-1.5 text-xs">
      <summary className="cursor-pointer rounded-md px-2 py-1.5 text-muted-foreground hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
        指标说明
      </summary>
      <dl className="space-y-2 px-2 py-1.5 leading-relaxed">
        {notes.map(({ label, description }) => (
          <div key={label}>
            <dt className="font-medium">{label}</dt>
            <dd className="text-muted-foreground">{description}</dd>
          </div>
        ))}
      </dl>
    </details>
  )
}
