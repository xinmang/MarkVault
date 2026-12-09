import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { resolveOceanBackground, type OceanBackgroundMode } from '@/lib/ocean-background'
import { DEFAULT_CUSTOM_COLOR, normalizeHexColor } from '@/lib/color-themes'

type Theme = 'light' | 'dark'
export type ColorTheme = 'default' | 'blue' | 'green' | 'orange' | 'violet' | 'custom'

interface ThemeStore {
  theme: Theme
  colorTheme: ColorTheme
  customColor: string
  oceanBackground: OceanBackgroundMode
  isAutoTheme: boolean
  setTheme: (theme: Theme) => void
  setColorTheme: (colorTheme: ColorTheme) => void
  setCustomColor: (color: string) => void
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
      oceanBackground: 'off',
      isAutoTheme: true,
      setTheme: (theme) => set({ theme, isAutoTheme: false }),
      setColorTheme: (colorTheme) => set({ colorTheme }),
      setCustomColor: (color) => set({ customColor: normalizeHexColor(color) }),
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
        return { ...merged, customColor: normalizeHexColor(merged.customColor) }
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
