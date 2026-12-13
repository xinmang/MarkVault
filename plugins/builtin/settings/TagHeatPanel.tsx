import type { CSSProperties } from 'react'
import { Droplets } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { ExperimentalTagHeatEffect, ExperimentalTagHeatStyle } from '@/lib/types'
import { getTagHeatRarity, resolveTagHeatEffect } from '../tag-heat/effects'
import type { BuiltinPanelProps } from './types'

interface TagHeatPreviewProps {
  style: ExperimentalTagHeatStyle
  effect: ExperimentalTagHeatEffect
  color: string
  intensity: number
}

type TagHeatPreviewStyle = CSSProperties & {
  '--tag-heat-color': string
  '--tag-heat-strength': number
}

function TagHeatPreview({ style, effect, color, intensity }: TagHeatPreviewProps) {
  const { t } = useTranslation('settings')
  const levels = [0.14, 0.36, 0.66, 1]

  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
      {levels.map((level, index) => {
        const opacity = (0.12 + level * 0.58) * (intensity / 100)
        const rarity = getTagHeatRarity(level)
        const resolvedEffect = resolveTagHeatEffect(effect, rarity)
        return (
          <div
            key={level}
            className="relative overflow-hidden rounded-lg border border-border bg-card px-3 py-2 text-center text-xs font-medium"
          >
            {style === 'fill' && (
              <div className="absolute inset-0" style={{ backgroundColor: color, opacity }} />
            )}
            {style === 'progress' && (
              <div className="absolute inset-x-0 bottom-0 h-1.5 bg-muted/30">
                <div
                  className="h-full"
                  style={{
                    width: `${level * 100}%`,
                    backgroundColor: color,
                    opacity: opacity + 0.2,
                  }}
                />
              </div>
            )}
            {style === 'liquid' && (
              <div
                className="tag-liquid-fill absolute inset-x-0 bottom-0"
                style={{
                  height: `${Math.max(8, level * 100)}%`,
                  backgroundColor: color,
                  opacity: opacity + 0.12,
                }}
              />
            )}
            {style === 'rarity' && (
              <div
                className={`tag-heat-card tag-heat-card--${rarity} tag-heat-card--effect-${resolvedEffect} absolute inset-0`}
                style={
                  {
                    '--tag-heat-color': color,
                    '--tag-heat-strength': Math.max(0.2, level * (intensity / 100)),
                  } as TagHeatPreviewStyle
                }
              >
                <div className="tag-heat-card__effect" />
                <div className="tag-heat-card__sparkles" />
              </div>
            )}
            <span className="relative z-10 block">{[8, 32, 72, 126][index]}</span>
            {style === 'rarity' && (
              <span className="relative z-10 mt-0.5 block text-[9px] text-muted-foreground">
                {t(`experimental.tagHeat.rarities.${rarity}`)}
              </span>
            )}
          </div>
        )
      })}
    </div>
  )
}

export function TagHeatPanel({
  preferences,
  onChange,
}: Pick<BuiltinPanelProps, 'preferences' | 'onChange'>) {
  const { t } = useTranslation('settings')
  const {
    experimental_tag_heat_style: style,
    experimental_tag_heat_effect: effect,
    experimental_tag_heat_color: color,
    experimental_tag_heat_intensity: intensity,
  } = preferences

  return (
    <div className="settings-plugin-options">
      <div className="space-y-5 border-t border-border pt-4">
        <label className="block space-y-2">
          <span className="text-sm font-medium">{t('experimental.tagHeat.style')}</span>
          <select
            value={style}
            onChange={(event) =>
              onChange({
                experimental_tag_heat_style: event.target.value as ExperimentalTagHeatStyle,
              })
            }
            className="input w-full"
          >
            <option value="fill">{t('experimental.tagHeat.styles.fill')}</option>
            <option value="progress">{t('experimental.tagHeat.styles.progress')}</option>
            <option value="liquid">{t('experimental.tagHeat.styles.liquid')}</option>
            <option value="rarity">{t('experimental.tagHeat.styles.rarity')}</option>
          </select>
        </label>

        {style === 'rarity' && (
          <label className="block space-y-2">
            <span className="text-sm font-medium">{t('experimental.tagHeat.effect')}</span>
            <select
              value={effect}
              onChange={(event) =>
                onChange({
                  experimental_tag_heat_effect: event.target.value as ExperimentalTagHeatEffect,
                })
              }
              className="input w-full"
            >
              <option value="auto">{t('experimental.tagHeat.effects.auto')}</option>
              <option value="foil">{t('experimental.tagHeat.effects.foil')}</option>
              <option value="diamond">{t('experimental.tagHeat.effects.diamond')}</option>
              <option value="sparkle">{t('experimental.tagHeat.effects.sparkle')}</option>
              <option value="prism">{t('experimental.tagHeat.effects.prism')}</option>
              <option value="galaxy">{t('experimental.tagHeat.effects.galaxy')}</option>
              <option value="none">{t('experimental.tagHeat.effects.none')}</option>
            </select>
            <p className="text-xs text-muted-foreground">{t('experimental.tagHeat.effectHint')}</p>
          </label>
        )}

        <div className="grid gap-4 sm:grid-cols-2">
          <label className="space-y-2">
            <span className="text-sm font-medium">{t('experimental.tagHeat.color')}</span>
            <div className="flex items-center gap-3">
              <input
                type="color"
                value={color}
                onChange={(event) => onChange({ experimental_tag_heat_color: event.target.value })}
                className="h-10 w-14 cursor-pointer rounded border border-border bg-transparent p-1"
              />
              <code className="flex-1 rounded-md border border-border bg-muted/40 px-3 py-2 font-mono text-sm">
                {color.toUpperCase()}
              </code>
            </div>
          </label>

          <label className="space-y-2">
            <span className="flex justify-between text-sm font-medium">
              <span>{t('experimental.tagHeat.intensity')}</span>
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
                onChange({ experimental_tag_heat_intensity: Number(event.target.value) })
              }
              className="lg-range w-full accent-primary"
            />
          </label>
        </div>

        <div className="space-y-2 rounded-lg bg-muted/40 p-3">
          <div className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
            <Droplets className="h-4 w-4" />
            {t('experimental.preview')}
          </div>
          <TagHeatPreview style={style} effect={effect} color={color} intensity={intensity} />
        </div>
      </div>
    </div>
  )
}
