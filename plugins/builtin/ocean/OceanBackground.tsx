import { useLayoutEffect, useRef } from 'react'
import { useThemeStore } from '@/stores/themeStore'
import { useMediaQuery } from '@/hooks/useMediaQuery'
import { useExperimentalFeatures } from '@/contexts/ExperimentalFeaturesContext'
import type { OceanBackgroundMode } from '@/lib/ocean-background'
import { AsciiOceanEngine } from './engine'

interface OceanBackgroundProps {
  mode: OceanBackgroundMode
  onReadyChange?: (ready: boolean) => void
}

export function OceanBackground({ mode, onReadyChange }: OceanBackgroundProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const engineRef = useRef<AsciiOceanEngine | null>(null)
  const dark = useThemeStore((state) => state.theme === 'dark')
  const reducedMotion = useMediaQuery('(prefers-reduced-motion: reduce)')
  const { motion } = useExperimentalFeatures()
  const animated = motion.enabled && !reducedMotion
  const optionsRef = useRef({ animated, dark })

  // 先同步本次提交的选项。模式同时变化时，旧引擎已清理，新引擎直接按最新设置画首帧。
  useLayoutEffect(() => {
    optionsRef.current = { animated, dark }
    engineRef.current?.setOptions(animated, dark)
  }, [animated, dark])

  useLayoutEffect(() => {
    const canvas = canvasRef.current
    if (mode === 'off' || !canvas?.getContext('2d')) return
    const { animated, dark } = optionsRef.current
    const engine = new AsciiOceanEngine(canvas, mode, animated, dark)
    engineRef.current = engine
    onReadyChange?.(true)
    return () => {
      onReadyChange?.(false)
      engineRef.current = null
      engine.destroy()
    }
  }, [mode, onReadyChange])

  if (mode === 'off') return null
  return <canvas ref={canvasRef} className="ocean-background" aria-hidden="true" />
}
