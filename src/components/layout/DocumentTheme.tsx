import { useLayoutEffect } from 'react'
import { useThemeStore } from '@/stores/themeStore'
import { useEffectiveColorTheme } from '@/hooks/useEffectiveColorTheme'
import { useBuiltinPlugin } from '@/plugins/context'
import {
  getLightModeAccent,
  getReadableForeground,
  normalizeHexColor,
  normalizeOptionalHexColor,
} from '@/lib/color-themes'

/** 页面根节点只在这里同步明暗与生效配色，避免切换明暗时绕过插件状态。 */
export function DocumentTheme() {
  const theme = useThemeStore((state) => state.theme)
  const customColor = useThemeStore((state) => state.customColor)
  const iconBgColor = useThemeStore((state) => state.iconBgColor)
  const relatedTagColor = useThemeStore((state) => state.relatedTagColor)
  const palettesEnabled = useBuiltinPlugin('palettes')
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

    // 自定义图标背景色同样受配色方案插件启停与安全模式隔离控制。
    const effectiveIconBg = palettesEnabled ? normalizeOptionalHexColor(iconBgColor) : null
    if (effectiveIconBg) {
      root.setAttribute('data-custom-icon-bg', 'on')
      root.style.setProperty('--palette-icon-bg', effectiveIconBg)
    } else {
      root.removeAttribute?.('data-custom-icon-bg')
      root.style.removeProperty?.('--palette-icon-bg')
    }

    // 自定义待选（虚线框）标签文字与高亮色，同样受配色方案插件隔离控制。
    const effectiveRelatedTag = palettesEnabled ? normalizeOptionalHexColor(relatedTagColor) : null
    if (effectiveRelatedTag) {
      root.setAttribute('data-custom-related-tag-color', 'on')
      root.style.setProperty('--palette-related-tag-color', effectiveRelatedTag)
    } else {
      root.removeAttribute?.('data-custom-related-tag-color')
      root.style.removeProperty?.('--palette-related-tag-color')
    }

    // 同步通知液态玻璃画布按最新主题/配色立刻重绘，避免颜色切换滞后半拍。
    if (typeof Event === 'function') window.dispatchEvent?.(new Event('markvault:theme-sync'))
  }, [theme, colorTheme, customColor, iconBgColor, relatedTagColor, palettesEnabled])
  return null
}
