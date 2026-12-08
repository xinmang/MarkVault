import { useEffect, useMemo, useRef, useState } from 'react'
import { useLiquidGlassTheme } from './context'

/** 两块画布共用上游的弹簧。菜单的选择、定位和焦点仍由调用方管理。 */
export function useGlassMenu(enabled: boolean, present: boolean) {
  const theme = useLiquidGlassTheme()
  // 外形不等待引擎下载；低动态效果和无 WebGL 的环境也使用相同的玻璃 CSS 回退。
  const appearance = enabled && Boolean(theme)
  const active = enabled && theme?.webgl && theme.animated
  const [module, setModule] = useState<typeof import('./vendor/glass-popup')>()
  const anchor = useRef<HTMLCanvasElement>(null)
  const panel = useRef<HTMLCanvasElement>(null)
  const hold = useRef<HTMLSpanElement>(null)
  const shadow = useRef<HTMLSpanElement>(null)

  useEffect(() => {
    if (!active) return
    let cancelled = false
    void import('./vendor/glass-popup').then(
      (result) => {
        if (!cancelled) setModule(result)
      },
      () => {}
    )
    return () => {
      cancelled = true
    }
  }, [active])

  const popup = useMemo(
    () => (active ? module?.createMorph(false, 'stretch', 'top', theme.highlight) : undefined),
    [active, module, theme?.highlight]
  )

  useEffect(() => popup?.setTrigger(anchor.current), [popup])
  useEffect(() => {
    if (present) return popup?.setPanel(panel.current, hold.current, shadow.current)
  }, [popup, present])

  return { appearance, active: Boolean(popup), anchor, panel, hold, shadow }
}
