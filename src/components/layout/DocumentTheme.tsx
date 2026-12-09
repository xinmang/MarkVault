import { useLayoutEffect } from 'react'
import { useThemeStore } from '@/stores/themeStore'
import { useEffectiveColorTheme } from '@/hooks/useEffectiveColorTheme'
import { getLightModeAccent, getReadableForeground, normalizeHexColor } from '@/lib/color-themes'

/** 页面根节点只在这里同步明暗与生效配色，避免切换明暗时绕过插件状态。 */
export function DocumentTheme() {
  const theme = useThemeStore((state) => state.theme)
  const customColor = useThemeStore((state) => state.customColor)
  const colorTheme = useEffectiveColorTheme()
  useLayoutEffect(() => {
    const root = document.documentElement
    root.setAttribute('data-theme', theme)
    root.setAttribute('data-color-theme', colorTheme)
    // 暗色模式由样式表与白色混合提亮，明亮模式在这里压暗过浅的颜色，保证文字可读。
    const normalizedColor = normalizeHexColor(customColor)
    const accent = theme === 'light' ? getLightModeAccent(normalizedColor) : normalizedColor
    root.style.setProperty('--palette-custom-primary', accent)
    root.style.setProperty('--palette-custom-foreground', getReadableForeground(accent))
  }, [theme, colorTheme, customColor])
  return null
}
