import type { CSSProperties } from 'react'
import { Clock3, CreditCard, Gem, Shuffle, Sparkles, Tag } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { NumberSetting } from '@/components/settings/BookmarkLoadingSettings'
import { SettingsSwitchRow } from '@/components/settings/SettingsSwitchRow'
import type { ExperimentalHoverCardEffect, ExperimentalHoverCardTheme } from '@/lib/types'
import { resolveHoverCardEffect } from '../hover-card/BookmarkHoverCard'
import type { BuiltinPanelProps } from './types'

interface HoverCardPreviewProps {
  theme: ExperimentalHoverCardTheme
  effect: ExperimentalHoverCardEffect
  accentColor: string
  intensity: number
  size: number
}

type HoverCardPreviewStyle = CSSProperties & {
  '--tcg-accent': string
  '--tcg-intensity': number
  '--tcg-pointer-x': string
  '--tcg-pointer-y': string
  '--tcg-rotate-x': string
  '--tcg-rotate-y': string
}

function HoverCardPreview({ theme, effect, accentColor, intensity, size }: HoverCardPreviewProps) {
  const { t } = useTranslation('settings')
  const resolvedEffect = resolveHoverCardEffect(effect, 'secret')
  const style: HoverCardPreviewStyle = {
    '--tcg-accent': accentColor,
    '--tcg-intensity': intensity / 100,
    '--tcg-pointer-x': '58%',
    '--tcg-pointer-y': '35%',
    '--tcg-rotate-x': '-1.5deg',
    '--tcg-rotate-y': '2.5deg',
  }

  return (
    <div
      className="mx-auto w-full py-2 transition-[max-width] duration-200"
      style={{ maxWidth: `${2.8 * size}px` }}
    >
      <div
        className={`bookmark-tcg-card bookmark-tcg-card--${theme} bookmark-tcg-card--secret bookmark-tcg-card--effect-${resolvedEffect}`}
        style={style}
      >
        <div className="bookmark-tcg-card__effect" />
        <div className="bookmark-tcg-card__sparkles" />
        <div className="bookmark-tcg-card__frame">
          <header className="bookmark-tcg-card__header">
            <div className="min-w-0">
              <div className="bookmark-tcg-card__series">MV · PREVIEW</div>
              <h2>{t('experimental.hoverCard.previewTitle')}</h2>
            </div>
            <div className="bookmark-tcg-card__rarity bookmark-tcg-card__rarity--secret">
              <Sparkles className="h-3.5 w-3.5" />
              {t('experimental.hoverCard.rarities.secret')}
            </div>
          </header>
          <div className="bookmark-tcg-card__artwork flex items-center justify-center">
            <Gem className="h-20 w-20" style={{ color: accentColor }} />
            <div className="bookmark-tcg-card__domain">markvault.local / collection</div>
          </div>
          <div className="bookmark-tcg-card__stats">
            <div>
              <Sparkles />
              <strong>128</strong>
              <span>{t('experimental.hoverCard.card.visits')}</span>
            </div>
            <div>
              <Tag />
              <strong>6</strong>
              <span>{t('experimental.hoverCard.card.tags')}</span>
            </div>
            <div>
              <CreditCard />
              <strong>4</strong>
              <span>{t('experimental.hoverCard.card.snapshots')}</span>
            </div>
          </div>
          <div className="bookmark-tcg-card__details">
            <div className="bookmark-tcg-card__description">
              {t('experimental.hoverCard.previewDescription')}
            </div>
            <div className="bookmark-tcg-card__tags">
              <span style={{ '--tag-color': '#20a39e' } as CSSProperties}>Design</span>
              <span style={{ '--tag-color': '#ef476f' } as CSSProperties}>Collection</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

export function HoverCardPanel({
  preferences,
  onChange,
}: Pick<BuiltinPanelProps, 'preferences' | 'onChange'>) {
  const { t } = useTranslation('settings')
  const {
    experimental_hover_card_theme: theme,
    experimental_hover_card_effect: effect,
    experimental_hover_card_accent_color: accentColor,
    experimental_hover_card_intensity: intensity,
    experimental_hover_card_size: size,
    experimental_hover_card_delay: delay,
    experimental_hover_card_advanced_clicks: advancedClicks,
    experimental_hover_card_collector_clicks: collectorClicks,
    experimental_hover_card_secret_clicks: secretClicks,
    experimental_hover_card_shuffle_enabled: shuffleEnabled,
  } = preferences

  return (
    <div className="settings-plugin-options">
      <div className="space-y-5 border-t border-border pt-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="space-y-2">
            <span className="text-sm font-medium">{t('experimental.hoverCard.theme')}</span>
            <select
              value={theme}
              onChange={(event) =>
                onChange({
                  experimental_hover_card_theme: event.target.value as ExperimentalHoverCardTheme,
                })
              }
              className="input w-full"
            >
              <option value="creature">{t('experimental.hoverCard.themes.creature')}</option>
              <option value="duelist">{t('experimental.hoverCard.themes.duelist')}</option>
              <option value="arcane">{t('experimental.hoverCard.themes.arcane')}</option>
            </select>
          </label>

          <label className="space-y-2">
            <span className="text-sm font-medium">{t('experimental.hoverCard.effect')}</span>
            <select
              value={effect}
              onChange={(event) =>
                onChange({
                  experimental_hover_card_effect: event.target.value as ExperimentalHoverCardEffect,
                })
              }
              className="input w-full"
            >
              <option value="auto">{t('experimental.hoverCard.effects.auto')}</option>
              <option value="foil">{t('experimental.hoverCard.effects.foil')}</option>
              <option value="prism">{t('experimental.hoverCard.effects.prism')}</option>
              <option value="galaxy">{t('experimental.hoverCard.effects.galaxy')}</option>
              <option value="none">{t('experimental.hoverCard.effects.none')}</option>
            </select>
          </label>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <label className="space-y-2">
            <span className="text-sm font-medium">{t('experimental.hoverCard.accentColor')}</span>
            <div className="flex items-center gap-3">
              <input
                type="color"
                value={accentColor}
                onChange={(event) =>
                  onChange({ experimental_hover_card_accent_color: event.target.value })
                }
                className="h-10 w-14 cursor-pointer rounded border border-border bg-transparent p-1"
              />
              <code className="flex-1 rounded-md border border-border bg-muted/40 px-3 py-2 font-mono text-sm">
                {accentColor.toUpperCase()}
              </code>
            </div>
          </label>

          <label className="space-y-2">
            <span className="flex justify-between text-sm font-medium">
              <span>{t('experimental.hoverCard.intensity')}</span>
              <span className="text-muted-foreground">{intensity}%</span>
            </span>
            <input
              type="range"
              min="20"
              max="100"
              step="5"
              value={intensity}
              style={{ '--lg-range-progress': `${((intensity - 20) / 80) * 100}%` } as CSSProperties}
              onChange={(event) =>
                onChange({ experimental_hover_card_intensity: Number(event.target.value) })
              }
              className="lg-range w-full accent-primary"
            />
          </label>
        </div>

        <label className="block space-y-2">
          <span className="flex justify-between text-sm font-medium">
            <span>{t('experimental.hoverCard.size')}</span>
            <span className="text-muted-foreground">{size}%</span>
          </span>
          <input
            type="range"
            min="75"
            max="125"
            step="5"
            value={size}
            style={{ '--lg-range-progress': `${((size - 75) / 50) * 100}%` } as CSSProperties}
            onChange={(event) =>
              onChange({ experimental_hover_card_size: Number(event.target.value) })
            }
            className="lg-range w-full accent-primary"
          />
        </label>

        <label className="block space-y-2">
          <span className="flex justify-between text-sm font-medium">
            <span className="flex items-center gap-2">
              <Clock3 className="h-4 w-4" />
              {t('experimental.hoverCard.delay')}
            </span>
            <span className="text-muted-foreground">{delay} ms</span>
          </span>
          <input
            type="range"
            min="100"
            max="1500"
            step="50"
            value={delay}
            style={{ '--lg-range-progress': `${((delay - 100) / 1400) * 100}%` } as CSSProperties}
            onChange={(event) =>
              onChange({ experimental_hover_card_delay: Number(event.target.value) })
            }
            className="lg-range w-full accent-primary"
          />
        </label>

        <div className="space-y-3">
          <div>
            <div className="text-sm font-medium">
              {t('experimental.hoverCard.thresholds.title')}
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              {t('experimental.hoverCard.thresholds.hint')}
            </p>
          </div>
          <div className="space-y-3">
            <NumberSetting
              id="hover-advanced-clicks"
              label={t('experimental.hoverCard.rarities.advanced')}
              value={advancedClicks}
              min={1}
              max={collectorClicks - 1}
              onChange={(value) => onChange({ experimental_hover_card_advanced_clicks: value })}
            />
            <NumberSetting
              id="hover-collector-clicks"
              label={t('experimental.hoverCard.rarities.collector')}
              value={collectorClicks}
              min={advancedClicks + 1}
              max={secretClicks - 1}
              onChange={(value) => onChange({ experimental_hover_card_collector_clicks: value })}
            />
            <NumberSetting
              id="hover-secret-clicks"
              label={t('experimental.hoverCard.rarities.secret')}
              value={secretClicks}
              min={collectorClicks + 1}
              max={100000}
              onChange={(value) => onChange({ experimental_hover_card_secret_clicks: value })}
            />
          </div>
        </div>

        <SettingsSwitchRow
          title={t('experimental.hoverCard.shuffle.title')}
          description={t('experimental.hoverCard.shuffle.hint')}
          icon={Shuffle}
          checked={shuffleEnabled}
          onChange={(value) => onChange({ experimental_hover_card_shuffle_enabled: value })}
        />

        <div className="space-y-3 rounded-lg bg-muted/40 p-3">
          <div className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
            <Gem className="h-4 w-4" />
            {t('experimental.preview')}
          </div>
          <div className="grid grid-cols-4 gap-1.5 text-center text-[10px] font-bold">
            {(['base', 'advanced', 'collector', 'secret'] as const).map((rarity) => (
              <span
                key={rarity}
                className={`bookmark-tcg-card__rarity bookmark-tcg-card__rarity--${rarity} justify-center`}
              >
                {t(`experimental.hoverCard.rarities.${rarity}`)}
              </span>
            ))}
          </div>
          <HoverCardPreview
            theme={theme}
            effect={effect}
            accentColor={accentColor}
            intensity={intensity}
            size={size}
          />
        </div>
      </div>
    </div>
  )
}
