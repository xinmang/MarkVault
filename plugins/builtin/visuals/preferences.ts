import type { DefaultBookmarkIcon, UserPreferences } from '@/lib/types'
import { effectiveOceanBackground, type OceanBackgroundMode } from '@/lib/ocean-background'
import { resolveMotionSettings, type MotionSettings } from '@/lib/motion'
import { preferredTheme } from '@/plugins/interface-themes'
import type { HoverCardSettings, UrlPrivacySettings } from '../hover-card/hoverCard'

/** 账号、本地缓存和不完整的分享偏好使用同一套浏览增强默认值。 */
export const DEFAULT_ENHANCEMENT_PREFERENCES = {
  default_bookmark_icon: 'orbital-spinner',
  experimental_tag_heat_enabled: false,
  experimental_tag_heat_style: 'fill',
  experimental_tag_heat_effect: 'auto',
  experimental_tag_heat_color: '#3b82f6',
  experimental_tag_heat_intensity: 65,
  experimental_url_privacy_enabled: false,
  experimental_url_privacy_effect: 'blur',
  experimental_url_privacy_strength: 6,
  experimental_hover_card_enabled: false,
  experimental_hover_card_theme: 'creature',
  experimental_hover_card_effect: 'auto',
  experimental_hover_card_accent_color: '#e11d48',
  experimental_hover_card_intensity: 75,
  experimental_hover_card_size: 100,
  experimental_hover_card_delay: 450,
  experimental_hover_card_advanced_clicks: 5,
  experimental_hover_card_collector_clicks: 20,
  experimental_hover_card_secret_clicks: 50,
  experimental_hover_card_shuffle_enabled: false,
} satisfies Partial<UserPreferences>

export interface HoverCardFeature extends HoverCardSettings {
  shuffleEnabled: boolean
}

export interface MotionFeature extends MotionSettings {
  /** 总开关开启且系统未要求减少动态效果。 */
  active: boolean
  reducedMotion: boolean
}

export interface VisualFeatures {
  defaultBookmarkIcon: DefaultBookmarkIcon
  vibeHubTheme: { enabled: boolean }
  uiUxProTheme: { enabled: boolean }
  asciiTheme: { enabled: boolean }
  liquidGlassTheme: { enabled: boolean }
  tagHeat: {
    enabled: boolean
    style: UserPreferences['experimental_tag_heat_style']
    effect: UserPreferences['experimental_tag_heat_effect']
    color: string
    intensity: number
  }
  urlPrivacy: UrlPrivacySettings
  hoverCard: HoverCardFeature
  motion: MotionFeature
  /** 未处于账号偏好 Provider 中时为 null，由页面使用浏览器本地选择。 */
  oceanBackground: OceanBackgroundMode | null
}

/** 只解析显示状态，不改写保存值。旧主题字段仅供现有消费者读取。 */
export function resolveVisualPreferences(
  preferences: Partial<UserPreferences>,
  available: (id: string) => boolean,
  reducedMotion: boolean,
  browserOcean: OceanBackgroundMode
) {
  const get = <Key extends keyof typeof DEFAULT_ENHANCEMENT_PREFERENCES>(key: Key) =>
    preferences[key] ?? DEFAULT_ENHANCEMENT_PREFERENCES[key]
  const theme = preferredTheme(preferences, available)
  const settings = resolveMotionSettings(preferences)
  const enabled = settings.enabled && available('motion')
  const features: VisualFeatures = {
    defaultBookmarkIcon: available('animated-icons') ? get('default_bookmark_icon') : 'letter',
    vibeHubTheme: { enabled: theme === 'vibehub' },
    uiUxProTheme: { enabled: theme === 'uiux-pro' },
    asciiTheme: { enabled: theme === 'ascii' },
    liquidGlassTheme: { enabled: theme === 'liquid-glass' },
    tagHeat: {
      enabled: available('tag-heat') && get('experimental_tag_heat_enabled'),
      style: get('experimental_tag_heat_style'),
      effect: get('experimental_tag_heat_effect'),
      color: get('experimental_tag_heat_color'),
      intensity: get('experimental_tag_heat_intensity'),
    },
    urlPrivacy: {
      enabled: available('url-privacy') && get('experimental_url_privacy_enabled'),
      effect: get('experimental_url_privacy_effect'),
      strength: get('experimental_url_privacy_strength'),
    },
    hoverCard: {
      enabled: available('hover-card') && get('experimental_hover_card_enabled'),
      theme: get('experimental_hover_card_theme'),
      effect: get('experimental_hover_card_effect'),
      accentColor: get('experimental_hover_card_accent_color'),
      intensity: get('experimental_hover_card_intensity'),
      size: get('experimental_hover_card_size'),
      delay: get('experimental_hover_card_delay'),
      advancedClicks: get('experimental_hover_card_advanced_clicks'),
      collectorClicks: get('experimental_hover_card_collector_clicks'),
      secretClicks: get('experimental_hover_card_secret_clicks'),
      shuffleEnabled: get('experimental_hover_card_shuffle_enabled'),
    },
    motion: { ...settings, enabled, active: enabled && !reducedMotion, reducedMotion },
    oceanBackground: available('ocean')
      ? effectiveOceanBackground(preferences, browserOcean)
      : 'off',
  }
  return { theme, cursor: available('cursor'), features }
}

export type VisualState = ReturnType<typeof resolveVisualPreferences>

const { features } = resolveVisualPreferences({}, () => true, false, 'off')
export const DEFAULT_VISUAL_FEATURES: VisualFeatures = {
  ...features,
  motion: { ...features.motion, active: false },
  oceanBackground: null,
}
