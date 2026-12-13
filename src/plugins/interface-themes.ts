import type { UserPreferences } from '@/lib/types'
import { INTERFACE_THEMES, type InterfaceThemeId } from './builtins'

export type InterfaceTheme = 'default' | InterfaceThemeId
type ThemePreference = Extract<keyof UserPreferences, `experimental_${string}_theme_enabled`>

const fallback = INTERFACE_THEMES.find((item) => item.fallback)
if (!fallback) throw new Error('内置登记表缺少兜底主题')
export const FALLBACK_THEME = fallback
const boundThemes = INTERFACE_THEMES.filter(
  (item): item is typeof item & { preference: ThemePreference } => Boolean(item.preference)
)
export const THEME_PREFERENCE_KEYS = boundThemes.map((item) => item.preference)
export const DOCUMENT_THEMES: readonly string[] = boundThemes.map((item) => item.id)

/** 旧数据可能同时开启多个主题，保留原来的优先级，后登记的可用主题优先。 */
export function preferredTheme(
  preferences?: Partial<UserPreferences>,
  available: (id: string) => boolean = () => true
): InterfaceThemeId | undefined {
  if (!preferences) return undefined
  for (let i = boundThemes.length - 1; i >= 0; i--) {
    const theme = boundThemes[i]!
    if (preferences[theme.preference] && available(theme.id)) return theme.id
  }
}

/** 选择默认界面或兜底主题时关闭全部偏好绑定的主题，兜底插件自身单独保存。 */
export function themeChanges(selected: InterfaceTheme): Pick<UserPreferences, ThemePreference> {
  return Object.fromEntries(
    boundThemes.map((theme) => [theme.preference, theme.id === selected])
  ) as Pick<UserPreferences, ThemePreference>
}

export const DEFAULT_THEME_PREFERENCES = themeChanges('default')

export function themePreferences(preferences: UserPreferences): Partial<UserPreferences> {
  const result: Partial<UserPreferences> = {}
  for (const key of THEME_PREFERENCE_KEYS) result[key] = preferences[key]
  return result
}
