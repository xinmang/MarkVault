import type { CSSProperties } from 'react'
import { Beaker } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { ExperimentalUrlPrivacyEffect } from '@/lib/types'
import type { BuiltinPanelProps } from './types'

interface UrlPrivacyPreviewProps {
  effect: ExperimentalUrlPrivacyEffect
  strength: number
}

type PreviewStyle = CSSProperties & {
  '--url-privacy-blur'?: string
  '--url-privacy-block-size'?: string
}

function UrlPrivacyPreview({ effect, strength }: UrlPrivacyPreviewProps) {
  const value = 'https://private.example.com/account'

  if (effect === 'mask') {
    return <span className="url-privacy-mask">██████████████████</span>
  }

  return (
    <span
      className={effect === 'blur' ? 'url-privacy-blur' : 'url-privacy-mosaic'}
      style={
        (effect === 'blur'
          ? { '--url-privacy-blur': `${1 + strength * 0.55}px` }
          : { '--url-privacy-block-size': `${3 + strength}px` }) as PreviewStyle
      }
    >
      {value}
    </span>
  )
}

export function UrlPrivacyPanel({
  preferences,
  onChange,
}: Pick<BuiltinPanelProps, 'preferences' | 'onChange'>) {
  const { t } = useTranslation('settings')
  const { experimental_url_privacy_effect: effect, experimental_url_privacy_strength: strength } =
    preferences

  return (
    <div className="settings-plugin-options">
      <div className="space-y-5 border-t border-border pt-4">
        <label className="block space-y-2">
          <span className="text-sm font-medium">{t('experimental.urlPrivacy.effect')}</span>
          <select
            value={effect}
            onChange={(event) =>
              onChange({
                experimental_url_privacy_effect: event.target.value as ExperimentalUrlPrivacyEffect,
              })
            }
            className="input w-full"
          >
            <option value="blur">{t('experimental.urlPrivacy.effects.blur')}</option>
            <option value="mosaic">{t('experimental.urlPrivacy.effects.mosaic')}</option>
            <option value="mask">{t('experimental.urlPrivacy.effects.mask')}</option>
          </select>
        </label>

        <label className="block space-y-2">
          <span className="flex justify-between text-sm font-medium">
            <span>{t('experimental.urlPrivacy.strength')}</span>
            <span className="text-muted-foreground">{strength}/12</span>
          </span>
          <input
            type="range"
            min="1"
            max="12"
            value={strength}
            style={{ '--lg-range-progress': `${((strength - 1) / 11) * 100}%` } as CSSProperties}
            onChange={(event) =>
              onChange({ experimental_url_privacy_strength: Number(event.target.value) })
            }
            className="lg-range w-full accent-primary"
          />
        </label>

        <div className="space-y-2 rounded-lg bg-muted/40 p-3">
          <div className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
            <Beaker className="h-4 w-4" />
            {t('experimental.preview')}
          </div>
          <div className="overflow-hidden rounded border border-border bg-card px-3 py-2 text-sm text-primary">
            <UrlPrivacyPreview effect={effect} strength={strength} />
          </div>
        </div>
      </div>
    </div>
  )
}
