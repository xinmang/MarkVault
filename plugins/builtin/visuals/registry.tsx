import { lazy, useLayoutEffect, type ReactNode } from 'react'
import { useMediaQuery } from '@/hooks/useMediaQuery'
import { applyMotionToRoot, clearMotionFromRoot } from '@/lib/motion'
import { usePlugins } from '@/plugins/context'
import { DOCUMENT_THEMES } from '@/plugins/interface-themes'
import { VisualBoundary } from '@/plugins/VisualBoundary'
import { BookmarkHoverCardProvider } from '../hover-card/BookmarkHoverCard'
import { LiquidGlass } from '../liquid-glass/LiquidGlass'
import type { VisualState } from './preferences'

const AsciiTheme = lazy(async () => ({ default: (await import('../ascii/AsciiTheme')).AsciiTheme }))
const VibeHubCursor = lazy(async () => ({
  default: (await import('../cursor/VibeHubCursor')).VibeHubCursor,
}))
const MotionEffects = lazy(async () => ({
  default: (await import('../motion/MotionEffects')).MotionEffects,
}))

/** 样式先于脚本和首帧绘制生效。只清理内置主题持有的属性。 */
function DocumentStyles({ theme, features: { motion } }: VisualState) {
  useLayoutEffect(() => {
    const root = document.documentElement
    if (theme) root.setAttribute('data-experimental-ui', theme)
    else if (DOCUMENT_THEMES.includes(root.getAttribute('data-experimental-ui') ?? '')) {
      root.removeAttribute('data-experimental-ui')
    }
    return () => {
      if (theme && root.getAttribute('data-experimental-ui') === theme) {
        root.removeAttribute('data-experimental-ui')
      }
    }
  }, [theme])

  useLayoutEffect(() => {
    applyMotionToRoot(document.documentElement, motion, motion.reducedMotion)
  }, [motion])
  useLayoutEffect(() => {
    const root = document.documentElement
    return () => clearMotionFromRoot(root)
  }, [])
  return null
}

function CursorEffect() {
  const finePointer = useMediaQuery('(pointer: fine)')
  return finePointer ? <VibeHubCursor enabled /> : null
}

function DocumentEffects({ theme, cursor, features: { motion } }: VisualState) {
  return (
    <>
      {theme === 'vibehub' && cursor && !motion.reducedMotion && (
        <VisualBoundary id="cursor">
          <CursorEffect />
        </VisualBoundary>
      )}
      {theme === 'ascii' && (
        <VisualBoundary id="ascii">
          <AsciiTheme enabled animated={motion.active} />
        </VisualBoundary>
      )}
      {motion.active && (
        <VisualBoundary id="motion">
          <MotionEffects enabled />
        </VisualBoundary>
      )}
    </>
  )
}

interface BuiltinVisualsProps {
  state: VisualState
  applyThemeToDocument: boolean
  children: ReactNode
}

/** 切换主题或目录刷新时保留业务子树，只增减独立的视觉层。 */
export function BuiltinVisuals({ state, applyThemeToDocument, children }: BuiltinVisualsProps) {
  const { loading } = usePlugins()
  const { hoverCard, urlPrivacy, motion } = state.features
  return (
    <>
      {applyThemeToDocument && <DocumentStyles {...state} />}
      <BookmarkHoverCardProvider
        settings={loading ? { ...hoverCard, enabled: false } : hoverCard}
        urlPrivacy={urlPrivacy}
      >
        <LiquidGlass
          enabled={applyThemeToDocument && state.theme === 'liquid-glass'}
          animated={motion.active}
        >
          {children}
        </LiquidGlass>
      </BookmarkHoverCardProvider>
      {applyThemeToDocument && !loading && <DocumentEffects {...state} />}
    </>
  )
}
