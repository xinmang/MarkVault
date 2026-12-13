import {
  forwardRef,
  lazy,
  useLayoutEffect,
  useMemo,
  type ComponentPropsWithoutRef,
  type ReactNode,
} from 'react'
import { useMediaQuery } from '@/hooks/useMediaQuery'
import { usePlugins } from '@/plugins/context'
import { useThemeStore } from '@/stores/themeStore'
import { LiquidGlassContext, useLiquidGlassTheme } from './context'
import { VisualBoundary } from '@/plugins/VisualBoundary'
import { resolveLiquidGlassConfig } from './settings'
import type { GlassDroplet, GlassOptics } from './vendor/glass-layer'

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
  const rawConfig = directory?.plugins.find(
    (item) => item.manifest.id === 'markvault.liquid-glass'
  )?.config
  const config = useMemo(() => resolveLiquidGlassConfig(rawConfig), [rawConfig])
  const glass = useMemo(
    () => (enabled ? { ...config, animated, webgl: !loading && !reduceTransparency } : null),
    [enabled, loading, reduceTransparency, config, animated]
  )

  // 首帧的 CSS 磨砂和稍后接管的 WebGL 共用同一组参数，不先按默认外观绘制。
  useLayoutEffect(() => {
    if (!enabled) return
    const root = document.documentElement
    root.style.setProperty('--lg-frost', config.frost + 'px')
    root.setAttribute('data-lg-background', config.background)
    return () => {
      root.style.removeProperty('--lg-frost')
      root.removeAttribute('data-lg-background')
    }
  }, [enabled, config.background, config.frost])

  return (
    <LiquidGlassContext.Provider value={glass}>
      {children}
      {enabled && !loading && animated && (
        <VisualBoundary id="liquid-glass">
          <GlassMotion />
        </VisualBoundary>
      )}
    </LiquidGlassContext.Provider>
  )
}

/** 放在现有控件内，由上游绘制底层玻璃，内容与事件仍由控件自己处理。 */
export function LiquidGlassSurface({
  kind = 'panel',
  droplet,
  tone = 'primary',
}: {
  kind?: 'panel' | 'search' | 'action' | 'preview' | 'thumb'
  droplet?: GlassDroplet
  tone?: GlassButtonTone
}) {
  const glass = useLiquidGlassTheme()
  const animated = glass?.animated ?? false
  const action = kind === 'action'
  const thumb = kind === 'thumb'
  const elastic = animated && action && Boolean(glass?.elastic)
  const tinted = action && tone !== 'neutral'
  const optics = useMemo<GlassOptics>(
    () => ({
      bendMode: 'bezel',
      tintColor: thumb ? '#fff' : undefined,
      bendDepth: 0.72,
      refraction: (glass?.refraction ?? 100) * 0.024,
      dispersion: 0.42,
      rimShine: 0.82,
      light: tinted ? 0.48 : 0.65,
      borderColor: '#ffffff',
      borderAlpha: 0.52,
      shadow: action ? 0.8 : thumb ? 0.9 : 0.5,
      saturation: 1.25,
      frostMix: 0.68,
      cursorLight: animated && Boolean(glass?.highlight),
      dark: { borderAlpha: 0.29 },
    }),
    [action, animated, glass?.highlight, glass?.refraction, thumb, tinted]
  )

  if (!glass?.webgl) return null

  return (
    <VisualBoundary id="liquid-glass">
      <GlassLayer
        material="clear"
        blur={
          action || kind === 'preview' || thumb
            ? 3
            : kind === 'search'
              ? glass.frost * 0.55
              : glass.frost
        }
        tint={tinted ? 0.92 : action || thumb ? 0.7 : kind === 'preview' ? 0.24 : 0.55}
        optics={optics}
        droplet={animated && glass.elastic ? droplet : 'none'}
        swell={elastic}
        pull={elastic}
        backdrop={
          thumb ? '.settings-toggle' : kind === 'preview' ? '.liquid-glass-preview' : undefined
        }
      />
    </VisualBoundary>
  )
}

type GlassButtonTone = 'neutral' | 'primary' | 'danger'
type GlassButtonProps = ComponentPropsWithoutRef<'button'> & { tone?: GlassButtonTone }

/** 按钮仍用原生交互，主题只在底层绘制玻璃。 */
export const LiquidGlassButton = forwardRef<HTMLButtonElement, GlassButtonProps>(
  function LiquidGlassButton(
    { type = 'button', tone = 'neutral', className, children, ...props },
    ref
  ) {
    return (
      <button
        {...props}
        ref={ref}
        type={type}
        data-lg-tone={tone}
        className={`lg-surface lg-surface--action ${className ?? ''}`.trimEnd()}
      >
        <LiquidGlassSurface kind="action" tone={tone} />
        {children}
      </button>
    )
  }
)

export function LiquidGlassNavLens({ value }: { value: string | null }) {
  const glass = useLiquidGlassTheme()
  const colorMode = useThemeStore((state) => state.theme)
  if (!glass?.webgl || !glass.animated) return null

  return (
    <VisualBoundary id="liquid-glass">
      <GlassLens key={colorMode} value={value} highlight={glass.highlight} />
    </VisualBoundary>
  )
}
