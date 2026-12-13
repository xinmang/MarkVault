import {
  createContext,
  lazy,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useState,
  type ComponentProps,
  type FocusEvent,
  type PointerEvent,
  type ReactNode,
} from 'react'
import type { Bookmark } from '@/lib/types'
import { logger } from '@/lib/logger'
import { BuiltinBoundary } from '@/plugins/BuiltinBoundary'
import { VisualBoundary } from '@/plugins/VisualBoundary'
import { createHoverCardController, type PreviewState } from './controller'
import type { HoverCardSettings, UrlPrivacySettings } from './hoverCard'

export type { HoverCardRarity, HoverCardSettings, UrlPrivacySettings } from './hoverCard'
// eslint-disable-next-line react-refresh/only-export-components
export { getHoverCardRarity, resolveHoverCardEffect } from './hoverCard'

const Preview = lazy(() => import('./BookmarkHoverCardPreview'))
const TradingCard = lazy(() => import('./BookmarkTradingCard'))
const HoverContext = createContext<ReturnType<typeof createHoverCardController> | null>(null)
const useClientLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect

export function BookmarkHoverCardProvider({
  settings,
  urlPrivacy,
  children,
}: {
  settings: HoverCardSettings
  urlPrivacy: UrlPrivacySettings
  children: ReactNode
}) {
  const [preview, setPreview] = useState<PreviewState | null>(null)
  const [controller] = useState(() => createHoverCardController(setPreview))

  useClientLayoutEffect(() => {
    if (!settings.enabled) return
    controller.enable(settings.delay)
    return controller.disable
  }, [controller, settings.enabled, settings.delay])

  return (
    <HoverContext.Provider value={controller}>
      {children}
      {settings.enabled && preview && (
        <VisualBoundary id="hover-card" onError={controller.disable}>
          <Preview preview={preview} settings={settings} urlPrivacy={urlPrivacy} />
        </VisualBoundary>
      )}
    </HoverContext.Provider>
  )
}

/** 同一书签可能在多个列表中出现，离开或卸载时仅取消当前条目的预览。 */
// eslint-disable-next-line react-refresh/only-export-components
export function useBookmarkHoverCard(bookmark: Bookmark) {
  const controller = useContext(HoverContext)
  const owner = useId()
  useEffect(() => () => controller?.hide(owner), [controller, owner, bookmark.id])

  return useMemo(
    () => ({
      onPointerEnter: (event: PointerEvent<HTMLElement>) => {
        if (event.pointerType === 'mouse') controller?.show(owner, bookmark, event.currentTarget)
      },
      onPointerMove: (event: PointerEvent<HTMLElement>) => {
        if (event.pointerType === 'mouse') controller?.move(owner, event.clientX, event.clientY)
      },
      onPointerLeave: () => controller?.hide(owner),
      onFocusCapture: (event: FocusEvent<HTMLElement>) =>
        controller?.show(owner, bookmark, event.currentTarget),
      onBlurCapture: (event: FocusEvent<HTMLElement>) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
          controller?.hide(owner)
        }
      },
    }),
    [bookmark, controller, owner]
  )
}

/** 收藏卡是独立视图，即使未启用悬停效果也应能展示和点击。 */
export function BookmarkTradingCard(props: ComponentProps<typeof TradingCard>) {
  const { bookmark, urlPrivacy, className } = props
  const placeholder = (
    <article className={`bookmark-tcg-card ${className ?? ''}`}>
      {urlPrivacy.enabled ? '█'.repeat(18) : bookmark.title || bookmark.url}
    </article>
  )
  return (
    <BuiltinBoundary
      loading={placeholder}
      fallback={() => placeholder}
      onError={(error) => logger.error('收藏卡不可用', error)}
    >
      <TradingCard {...props} />
    </BuiltinBoundary>
  )
}
