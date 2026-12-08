import { useEffect, useMemo, useRef, useState } from 'react'
import { useExperimentalFeatures } from '@/contexts/ExperimentalFeaturesContext'
import { useMediaQuery } from '@/hooks/useMediaQuery'

/** 复用上游的单弹簧展开，不改动引擎和着色器；无 WebGL 时由 CSS 提供磨砂回退。 */
export function useAgentGlassPopup(present: boolean) {
  const { motion } = useExperimentalFeatures()
  const reduceTransparency = useMediaQuery('(prefers-reduced-transparency: reduce)')
  const [module, setModule] =
    useState<typeof import('../../../plugins/builtin/liquid-glass/vendor/glass-popup')>()
  const anchor = useRef<HTMLCanvasElement>(null)
  const panel = useRef<HTMLCanvasElement>(null)
  const hold = useRef<HTMLSpanElement>(null)
  const shadow = useRef<HTMLSpanElement>(null)
  const enabled = motion.active && !reduceTransparency
  useEffect(() => {
    if (!enabled) return
    let cancelled = false
    void import('../../../plugins/builtin/liquid-glass/vendor/glass-popup').then(
      (next) => {
        if (!cancelled) setModule(next)
      },
      () => {}
    )
    return () => {
      cancelled = true
    }
  }, [enabled])
  const popup = useMemo(
    () => (enabled ? module?.createMorph(false, 'grow', 'bottom', true) : undefined),
    [enabled, module]
  )
  useEffect(() => popup?.setTrigger(anchor.current), [popup])
  useEffect(() => {
    if (present) return popup?.setPanel(panel.current, hold.current, shadow.current)
  }, [popup, present])
  return { active: Boolean(popup), anchor, panel, hold, shadow, animated: motion.active }
}
