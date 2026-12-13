import { useState, type CSSProperties } from 'react'
import {
  Archive,
  CalendarDays,
  Camera,
  Eye,
  Globe2,
  Pin,
  Sparkles,
  Tags,
} from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { Bookmark } from '@/lib/types'
import { getFaviconUrl } from '@/components/bookmarks/bookmark-utils'
import { hasImageFailed, markImageFailed } from '@/lib/image-failures'
import {
  getHoverCardRarity,
  resolveHoverCardEffect,
  type HoverCardSettings,
  type UrlPrivacySettings,
} from './hoverCard'

type TradingCardStyle = CSSProperties & {
  '--tcg-accent': string
  '--tcg-intensity': number
  '--tcg-pointer-x': string
  '--tcg-pointer-y': string
  '--tcg-rotate-x': string
  '--tcg-rotate-y': string
}

function formatCardDate(value: string | null | undefined, locale: string, fallback: string) {
  if (!value) return fallback
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return fallback
  return new Intl.DateTimeFormat(locale, { year: 'numeric', month: 'short', day: 'numeric' }).format(date)
}

function CardUrl({ value, privacy }: { value: string; privacy: UrlPrivacySettings }) {
  if (!privacy.enabled) return <>{value}</>
  if (privacy.effect === 'mask') return <span className="url-privacy-mask">{'█'.repeat(18)}</span>

  const strength = Math.min(12, Math.max(1, privacy.strength))
  const style = privacy.effect === 'blur'
    ? { '--url-privacy-blur': `${1 + strength * 0.55}px` }
    : { '--url-privacy-block-size': `${3 + strength}px` }

  return (
    <span
      className={privacy.effect === 'blur' ? 'url-privacy-blur' : 'url-privacy-mosaic'}
      style={style as CSSProperties}
      aria-hidden="true"
    >
      {value}
    </span>
  )
}

export default function BookmarkTradingCard({
  bookmark,
  settings,
  urlPrivacy,
  pointerX = 0.5,
  pointerY = 0.5,
  className = '',
}: {
  bookmark: Bookmark
  settings: HoverCardSettings
  urlPrivacy: UrlPrivacySettings
  pointerX?: number
  pointerY?: number
  className?: string
}) {
  const { t, i18n } = useTranslation('settings')
  const rarity = getHoverCardRarity(bookmark.click_count ?? 0, settings)
  const effect = resolveHoverCardEffect(settings.effect, rarity)
  const reduceMotion = typeof window !== 'undefined'
    && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  const tiltStrength = effect === 'none' || reduceMotion ? 0 : 2 + (settings.intensity / 100) * 5
  const style: TradingCardStyle = {
    '--tcg-accent': settings.accentColor,
    '--tcg-intensity': settings.intensity / 100,
    '--tcg-pointer-x': `${pointerX * 100}%`,
    '--tcg-pointer-y': `${pointerY * 100}%`,
    '--tcg-rotate-x': `${(0.5 - pointerY) * tiltStrength}deg`,
    '--tcg-rotate-y': `${(pointerX - 0.5) * tiltStrength}deg`,
  }
  // 隐私模式下不为回退图标向第三方发送书签域名。
  const [, setFailedCount] = useState(0)
  const artwork = [
    { url: bookmark.screenshot?.url, kind: 'is-screenshot' },
    { url: bookmark.cover_image, kind: 'is-cover' },
    { url: bookmark.favicon, kind: 'is-icon' },
    { url: urlPrivacy.enabled ? '' : getFaviconUrl(bookmark.url), kind: 'is-icon' },
  ].find((item) => !!item.url && !hasImageFailed(item.url))
  const isScreenshot = artwork?.kind === 'is-screenshot'
  const domain = (() => {
    try {
      return new URL(bookmark.url).hostname.replace(/^www\./, '')
    } catch {
      return bookmark.url
    }
  })()
  const noValue = t('experimental.hoverCard.card.never')

  return (
    <article
      className={`bookmark-tcg-card bookmark-tcg-card--${settings.theme} bookmark-tcg-card--${rarity} bookmark-tcg-card--effect-${effect} ${className}`.trim()}
      style={style}
    >
      <div className="bookmark-tcg-card__effect" />
      <div className="bookmark-tcg-card__sparkles" />

      <div className="bookmark-tcg-card__frame">
        <header className="bookmark-tcg-card__header">
          <div className="min-w-0">
            <div className="bookmark-tcg-card__series">
              MV · {bookmark.id.slice(0, 8).toUpperCase()}
            </div>
            <h2>
              {!bookmark.title || bookmark.title === bookmark.url || bookmark.title === domain
                ? <CardUrl value={bookmark.title || domain} privacy={urlPrivacy} />
                : bookmark.title}
            </h2>
          </div>
          <div className={`bookmark-tcg-card__rarity bookmark-tcg-card__rarity--${rarity}`}>
            <Sparkles className="h-3.5 w-3.5" />
            {t(`experimental.hoverCard.rarities.${rarity}`)}
          </div>
        </header>

        <div className={`bookmark-tcg-card__artwork${isScreenshot ? ' is-screenshot' : ''}`}>
          {artwork?.url && (
            <img
              src={artwork.url}
              alt=""
              className={artwork.kind}
              onError={() => {
                markImageFailed(artwork.url)
                setFailedCount((count) => count + 1)
              }}
            />
          )}
          <div className="bookmark-tcg-card__domain">
            <Globe2 className="h-3.5 w-3.5" />
            <CardUrl value={domain} privacy={urlPrivacy} />
          </div>
        </div>

        <div className="bookmark-tcg-card__stats">
          <div><Eye /><strong>{bookmark.click_count ?? 0}</strong><span>{t('experimental.hoverCard.card.visits')}</span></div>
          <div><Tags /><strong>{bookmark.tags?.length ?? 0}</strong><span>{t('experimental.hoverCard.card.tags')}</span></div>
          <div><Camera /><strong>{bookmark.snapshot_count ?? (bookmark.has_snapshot ? 1 : 0)}</strong><span>{t('experimental.hoverCard.card.snapshots')}</span></div>
        </div>

        <div className="bookmark-tcg-card__details">
          <div className="bookmark-tcg-card__url">
            <Globe2 />
            <CardUrl value={bookmark.url} privacy={urlPrivacy} />
          </div>
          <div className="bookmark-tcg-card__description">
            {bookmark.description || t('experimental.hoverCard.card.noDescription')}
          </div>

          {bookmark.ai_summary && (
            <div className="bookmark-tcg-card__summary">
              <span>AI</span>
              <p>{bookmark.ai_summary}</p>
            </div>
          )}

          {bookmark.tags?.length > 0 && (
            <div className="bookmark-tcg-card__tags">
              {bookmark.tags.map((tag) => (
                <span key={tag.id} style={{ '--tag-color': tag.color || settings.accentColor } as CSSProperties}>
                  {tag.name}
                </span>
              ))}
            </div>
          )}

          <div className="bookmark-tcg-card__status">
            {bookmark.is_pinned && <span><Pin />{t('experimental.hoverCard.card.pinned')}</span>}
            {bookmark.is_archived && <span><Archive />{t('experimental.hoverCard.card.archived')}</span>}
            <span><Globe2 />{t(`experimental.hoverCard.card.${bookmark.is_public ? 'public' : 'private'}`)}</span>
          </div>
        </div>

        <footer className="bookmark-tcg-card__footer">
          <div>
            <CalendarDays />
            <span>{t('experimental.hoverCard.card.created')}</span>
            <strong>{formatCardDate(bookmark.created_at, i18n.language, noValue)}</strong>
          </div>
          <div>
            <Sparkles />
            <span>{t('experimental.hoverCard.card.updated')}</span>
            <strong>{formatCardDate(bookmark.updated_at, i18n.language, noValue)}</strong>
          </div>
          <div>
            <Eye />
            <span>{t('experimental.hoverCard.card.lastVisited')}</span>
            <strong>{formatCardDate(bookmark.last_clicked_at, i18n.language, noValue)}</strong>
          </div>
        </footer>
      </div>
    </article>
  )
}
