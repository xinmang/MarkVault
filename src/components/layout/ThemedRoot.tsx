import type React from 'react'
import { useThemeStore } from '@/stores/themeStore'
import { usePluginBackground } from '@/plugins/PluginBackground'
import { useEffectiveColorTheme } from '@/hooks/useEffectiveColorTheme'

export function ThemedRoot({
  children,
  className = '',
  style,
}: {
  children: React.ReactNode
  className?: string
  style?: React.CSSProperties
}) {
  const theme = useThemeStore((state) => state.theme)
  const colorTheme = useEffectiveColorTheme()
  const background = usePluginBackground()

  return (
    <div
      className={`themed-root min-h-screen ${background.className} ${className}`.trim()}
      style={{ backgroundColor: 'var(--background)', ...style }}
      data-theme={theme}
      data-color-theme={colorTheme}
    >
      {background.layer}
      {children}
    </div>
  )
}
