import {
  forwardRef,
  lazy,
  useEffect,
  useLayoutEffect,
  useMemo,
  useState,
  type ComponentPropsWithoutRef,
  type ReactNode,
} from 'react'
import { useMediaQuery } from '@/hooks/useMediaQuery'
import { usePlugins } from '@/plugins/context'
import { useThemeStore } from '@/stores/themeStore'
import {
  LiquidGlassContext,
  LiquidGlassDraftContext,
  useLiquidGlassTheme,
} from './context'
import { VisualBoundary } from '@/plugins/VisualBoundary'
import { resolveLiquidGlassConfig } from './settings'
import type { GlassDroplet, GlassMaterial, GlassOptics } from './vendor/glass-layer'

const GlassMotion = lazy(() => import('./glass-motion'))
const GlassLayer = lazy(() => import('./vendor/glass-layer'))
const GlassLens = lazy(async () => ({
  default: (await import('./vendor/glass-lens')).GlassLens,
}))

export function LiquidGlass({
  enabled,
  animated,
  children,
}: {
  enabled: boolean
  animated: boolean
  children: ReactNode
}) {
  const { directory, loading } = usePlugins()
  const reduceTransparency = useMediaQuery('(prefers-reduced-transparency: reduce)')
  const [draftConfig, setDraftConfig] = useState<Record<string, unknown> | null>(null)
  const rawConfig = directory?.plugins.find(
    (item) => item.manifest.id === 'markvault.liquid-glass'
  )?.config
  const effectiveRaw = draftConfig ?? rawConfig
  const config = useMemo(() => resolveLiquidGlassConfig(effectiveRaw), [effectiveRaw])
  const glass = useMemo(
    () => (enabled ? { ...config, animated, webgl: !loading && !reduceTransparency } : null),
    [enabled, loading, reduceTransparency, config, animated]
  )

  // 首帧的 CSS 磨砂、背景与节奏和稍后接管的 WebGL 共用同一组参数，不先按默认外观绘制。
  useLayoutEffect(() => {
    if (!enabled) return
    const root = document.documentElement
    root.style.setProperty('--lg-frost', config.frost + 'px')
    root.style.setProperty('--lg-saturation', config.saturation + '%')
    root.setAttribute('data-lg-background', config.background)
    root.setAttribute('data-lg-material', config.material)
    root.setAttribute('data-glass-tempo', config.tempo)
    return () => {
      root.style.removeProperty('--lg-frost')
      root.style.removeProperty('--lg-saturation')
      root.removeAttribute('data-lg-background')
      root.removeAttribute('data-lg-material')
      root.removeAttribute('data-glass-tempo')
    }
  }, [enabled, config.background, config.frost, config.material, config.saturation, config.tempo])

  // 引擎按需加载后同步全局交互节奏（default / quick），避免静态打包 WebGL 引擎。
  useEffect(() => {
    if (!enabled || loading) return
    let active = true
    void import('./vendor/engine')
      .then(({ setGlassTempo }) => {
        if (active) setGlassTempo(config.tempo)
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [enabled, loading, config.tempo])

  return (
    <LiquidGlassDraftContext.Provider value={setDraftConfig}>
      <LiquidGlassContext.Provider value={glass}>
        {children}
        {enabled && !loading && animated && (
          <VisualBoundary id="liquid-glass">
            <GlassMotion />
          </VisualBoundary>
        )}
      </LiquidGlassContext.Provider>
    </LiquidGlassDraftContext.Provider>
  )
}

/** 放在现有控件内，由上游绘制底层玻璃，内容与事件仍由控件自己处理。 */
export function LiquidGlassSurface({
  kind = 'panel',
  droplet,
  tone = 'primary',
  material,
  backdrop,
  restHeight,
}: {
  kind?: 'panel' | 'search' | 'action' | 'preview'
  droplet?: GlassDroplet
  tone?: GlassButtonTone
  material?: GlassMaterial
  backdrop?: string
  restHeight?: number
}) {
  const glass = useLiquidGlassTheme()
  const animated = glass?.animated ?? false
  const action = kind === 'action'
  const elastic = animated && action && Boolean(glass?.elastic)
  const tintedTone = action && tone !== 'neutral'

  // 着色主按钮/危险按钮始终使用 tinted；中性操作按钮与下拉菜单触发器保持一致，
  // 在 auto 模式下统一使用透明折射玻璃，仅当用户显式选择 tinted 材质时全部切为着色玻璃。
  const resolvedMaterial: GlassMaterial = useMemo(() => {
    if (material) return material
    if (tintedTone) return 'tinted'
    if (kind === 'preview') return 'clear'
    const mode = glass?.material ?? 'auto'
    if (mode === 'tinted') return 'tinted'
    return 'clear'
  }, [glass?.material, kind, material, tintedTone])

  const optics = useMemo<GlassOptics>(() => {
    const bendMode = glass?.bendMode ?? 'bezel'
    const rawRefraction = glass?.refraction ?? 100
    const refraction = bendMode === 'bezel' ? rawRefraction * 0.022 : rawRefraction * 0.01
    return {
      bendMode,
      bendDepth: bendMode === 'bezel' ? 0.72 : 1,
      refraction,
      dispersion: (glass?.dispersion ?? 42) / 100,
      rimShine: bendMode === 'bezel' ? 0.85 : 0,
      light: tintedTone ? 0.65 : 0.75,
      borderColor: '#ffffff',
      borderAlpha: 0.52,
      shadow: action ? 0.8 : 0.5,
      saturation: (glass?.saturation ?? 125) / 100,
      frostMix: 0.68,
      cursorLight: animated && Boolean(glass?.highlight),
      dark: { borderAlpha: 0.29 },
    }
  }, [
    action,
    animated,
    glass?.bendMode,
    glass?.dispersion,
    glass?.highlight,
    glass?.refraction,
    glass?.saturation,
    tintedTone,
  ])

  if (!glass?.webgl) return null

  return (
    <VisualBoundary id="liquid-glass">
      <GlassLayer
        material={resolvedMaterial}
        blur={
          action || kind === 'preview'
            ? 3
            : kind === 'search'
              ? Math.round(glass.frost * 0.55)
              : glass.frost
        }
        tint={tintedTone ? 0.92 : action ? 0.6 : kind === 'preview' ? 0.24 : 0.58}
        optics={optics}
        droplet={animated && glass.elastic ? droplet : 'none'}
        swell={elastic}
        pull={elastic}
        restHeight={restHeight}
        backdrop={backdrop ?? (kind === 'preview' ? '.liquid-glass-preview' : undefined)}
      />
    </VisualBoundary>
  )
}

type GlassButtonTone = 'neutral' | 'primary' | 'danger'
type GlassButtonProps = ComponentPropsWithoutRef<'button'> & {
  tone?: GlassButtonTone
  material?: GlassMaterial
}

/** 按钮仍用原生交互，主题只在底层绘制玻璃。 */
export const LiquidGlassButton = forwardRef<HTMLButtonElement, GlassButtonProps>(
  function LiquidGlassButton(
    { type = 'button', tone = 'neutral', material, className, children, ...props },
    ref
  ) {
    return (
      <button
        {...props}
        ref={ref}
        type={type}
        data-glass-host=""
        data-lg-tone={tone}
        className={`lg-surface lg-surface--action ${className ?? ''}`.trimEnd()}
      >
        <LiquidGlassSurface kind="action" tone={tone} material={material} />
        {children}
      </button>
    )
  }
)

export function LiquidGlassNavLens({
  value,
  disabled = false,
}: {
  value: string | null
  disabled?: boolean
}) {
  const glass = useLiquidGlassTheme()
  const colorMode = useThemeStore((state) => state.theme)
  if (!glass?.webgl || !glass.animated || !glass.lens || disabled) return null

  return (
    <VisualBoundary id="liquid-glass">
      <GlassLens key={colorMode} value={value} highlight={glass.highlight} />
    </VisualBoundary>
  )
}
