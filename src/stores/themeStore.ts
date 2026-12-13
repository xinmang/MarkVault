import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { resolveOceanBackground, type OceanBackgroundMode } from '@/lib/ocean-background'
import {
  DEFAULT_CUSTOM_COLOR,
  normalizeHexColor,
  normalizeOptionalHexColor,
} from '@/lib/color-themes'

type Theme = 'light' | 'dark'
export type ColorTheme = 'default' | 'blue' | 'green' | 'orange' | 'violet' | 'custom'

interface ThemeStore {
  theme: Theme
  colorTheme: ColorTheme
  customColor: string
  /** 自定义图标背景色；为 null 时跟随当前配色方案自动计算。 */
  iconBgColor: string | null
  /** 自定义待选（虚线框关联）标签的文字与边框高亮色；为 null 时跟随当前配色方案。 */
  relatedTagColor: string | null
  oceanBackground: OceanBackgroundMode
  isAutoTheme: boolean
  setTheme: (theme: Theme) => void
  setColorTheme: (colorTheme: ColorTheme) => void
  setCustomColor: (color: string) => void
  setIconBgColor: (color: string | null) => void
  setRelatedTagColor: (color: string | null) => void
  setOceanBackground: (mode: OceanBackgroundMode) => void
  toggleTheme: () => void
}

const getSystemTheme = (): Theme => {
  if (typeof window === 'undefined') return 'light'
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

export const useThemeStore = create<ThemeStore>()(
  persist(
    (set) => ({
      theme: getSystemTheme(),
      colorTheme: 'default',
      customColor: DEFAULT_CUSTOM_COLOR,
      iconBgColor: null,
      relatedTagColor: null,
      oceanBackground: 'off',
      isAutoTheme: true,
      setTheme: (theme) => set({ theme, isAutoTheme: false }),
      setColorTheme: (colorTheme) => set({ colorTheme }),
      setCustomColor: (color) => set({ customColor: normalizeHexColor(color) }),
      setIconBgColor: (color) => set({ iconBgColor: normalizeOptionalHexColor(color) }),
      setRelatedTagColor: (color) => set({ relatedTagColor: normalizeOptionalHexColor(color) }),
      setOceanBackground: (mode) => set({ oceanBackground: resolveOceanBackground(mode) }),
      toggleTheme: () =>
        set((state) => ({
          theme: state.theme === 'light' ? 'dark' : 'light',
          isAutoTheme: false,
        })),
    }),
    {
      name: 'theme-storage',
      // 浏览器中保存的颜色可能被手动改坏，恢复时统一规范化，色样与取色器始终拿到有效值。
      merge: (persisted, current) => {
        const merged = { ...current, ...(persisted as Partial<ThemeStore> | undefined) }
        return {
          ...merged,
          customColor: normalizeHexColor(merged.customColor),
          iconBgColor: normalizeOptionalHexColor(merged.iconBgColor),
          relatedTagColor: normalizeOptionalHexColor(merged.relatedTagColor),
        }
      },
    }
  )
)

if (typeof window !== 'undefined') {
  const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)')
  const handleThemeChange = (e: MediaQueryListEvent) => {
    if (useThemeStore.getState().isAutoTheme) {
      useThemeStore.setState({ theme: e.matches ? 'dark' : 'light' })
    }
  }

  if (mediaQuery.addEventListener) {
    mediaQuery.addEventListener('change', handleThemeChange)
  } else {
    mediaQuery.addListener(handleThemeChange)
  }
}
