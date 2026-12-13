import * as React from 'react'

const PresentationContext = React.createContext(true)

export function usePresentationActive() {
  return React.useContext(PresentationContext)
}

/** 保留过渡所需的网格子项，仅在展开或正在收起时构造详情。 */
export function DisclosureDetails({ children }: { children: () => React.ReactNode }) {
  const active = usePresentationActive()
  return <div className="min-h-0 overflow-hidden">{active && children()}</div>
}

/** 外层收起时保持已显示的子项完成过渡，不唤醒从未打开的详情。 */
export function RetainedDisclosure({
  open,
  children,
  ...props
}: React.ComponentPropsWithoutRef<'div'> & { open: boolean }) {
  const parentActive = usePresentationActive()
  const elementRef = React.useRef<HTMLDivElement>(null)
  const [retained, setRetained] = React.useState(open)
  if (open && !retained) setRetained(true)
  const closing = !open && retained

  React.useLayoutEffect(() => {
    if (!closing) return
    const element = elementRef.current
    if (!element || typeof element.getAnimations !== 'function') {
      setRetained(false)
      return
    }
    let cancelled = false
    const finish = () => {
      if (cancelled || !element.isConnected) return
      const transitions = element.getAnimations().filter((animation) => {
        const property = (animation as Animation & { transitionProperty?: string }).transitionProperty
        return (
          (property === 'grid-template-rows' || property === 'opacity') &&
          (animation.pending || animation.playState === 'running' || animation.playState === 'paused')
        )
      })
      if (transitions.length) {
        // Cancellation can replace a transition; inspect again before declaring the disclosure closed.
        void Promise.allSettled(transitions.map((animation) => animation.finished)).then(finish)
      } else {
        setRetained(false)
      }
    }
    finish()
    return () => {
      cancelled = true
    }
  }, [closing])

  return (
    <div {...props} ref={elementRef}>
      <PresentationContext value={parentActive && (open || closing)}>{children}</PresentationContext>
    </div>
  )
}
