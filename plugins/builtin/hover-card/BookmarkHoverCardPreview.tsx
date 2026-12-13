import { createPortal } from 'react-dom'
import BookmarkTradingCard from './BookmarkTradingCard'
import type { PreviewState } from './controller'
import type { HoverCardSettings, UrlPrivacySettings } from './hoverCard'

const HOVER_CARD_WIDTH = 356
const HOVER_CARD_HEIGHT = 590

function getCardPosition(anchor: PreviewState['anchor'], size: number) {
  const gap = 18
  const margin = 12
  const requestedScale = Math.min(1.25, Math.max(0.75, size / 100))
  const availableWidth = Math.max(1, window.innerWidth - margin * 2)
  const availableHeight = Math.max(1, window.innerHeight - margin * 2)
  const scale = Math.min(
    requestedScale,
    availableWidth / HOVER_CARD_WIDTH,
    availableHeight / HOVER_CARD_HEIGHT,
  )
  const cardWidth = HOVER_CARD_WIDTH * scale
  const cardHeight = HOVER_CARD_HEIGHT * scale
  const rightPosition = anchor.right + gap
  const leftPosition = anchor.left - cardWidth - gap
  const left = rightPosition + cardWidth <= window.innerWidth - margin
    ? rightPosition
    : leftPosition >= margin
      ? leftPosition
      : Math.max(margin, (window.innerWidth - cardWidth) / 2)
  const top = Math.min(
    Math.max(margin, anchor.top - 8),
    Math.max(margin, window.innerHeight - cardHeight - margin),
  )
  return { left, top, cardWidth, cardHeight, scale }
}

export default function BookmarkHoverCardPreview({
  preview,
  settings,
  urlPrivacy,
}: {
  preview: PreviewState
  settings: HoverCardSettings
  urlPrivacy: UrlPrivacySettings
}) {
  const position = getCardPosition(preview.anchor, settings.size)

  return createPortal(
    <div
      className="bookmark-tcg-preview"
      style={{
        left: position.left,
        top: position.top,
        width: position.cardWidth,
        height: position.cardHeight,
      }}
      aria-hidden="true"
    >
      <div
        className="bookmark-tcg-preview__scale"
        style={{
          width: HOVER_CARD_WIDTH,
          maxHeight: HOVER_CARD_HEIGHT,
          transform: `scale(${position.scale})`,
        }}
      >
        <BookmarkTradingCard
          bookmark={preview.bookmark}
          settings={settings}
          urlPrivacy={urlPrivacy}
          pointerX={preview.pointerX}
          pointerY={preview.pointerY}
        />
      </div>
    </div>,
    document.body,
  )
}
