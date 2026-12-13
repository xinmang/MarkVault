import type {
  ExperimentalHoverCardEffect,
  ExperimentalHoverCardTheme,
  ExperimentalUrlPrivacyEffect,
} from '@/lib/types'

export type HoverCardRarity = 'base' | 'advanced' | 'collector' | 'secret'

export interface HoverCardSettings {
  enabled: boolean
  theme: ExperimentalHoverCardTheme
  effect: ExperimentalHoverCardEffect
  accentColor: string
  intensity: number
  size: number
  delay: number
  advancedClicks: number
  collectorClicks: number
  secretClicks: number
}

export interface UrlPrivacySettings {
  enabled: boolean
  effect: ExperimentalUrlPrivacyEffect
  strength: number
}

export function getHoverCardRarity(
  clickCount: number,
  settings: Pick<HoverCardSettings, 'advancedClicks' | 'collectorClicks' | 'secretClicks'>,
): HoverCardRarity {
  if (clickCount >= settings.secretClicks) return 'secret'
  if (clickCount >= settings.collectorClicks) return 'collector'
  if (clickCount >= settings.advancedClicks) return 'advanced'
  return 'base'
}

export function resolveHoverCardEffect(
  effect: ExperimentalHoverCardEffect,
  rarity: HoverCardRarity,
): Exclude<ExperimentalHoverCardEffect, 'auto'> {
  if (effect !== 'auto') return effect
  if (rarity === 'secret') return 'galaxy'
  if (rarity === 'collector') return 'prism'
  if (rarity === 'advanced') return 'foil'
  return 'none'
}
