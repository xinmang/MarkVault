import type React from 'react'
import { useTranslation } from 'react-i18next'
import { useThemeStore } from '@/stores/themeStore'
import { toggleThemeWithTransition } from '@/lib/theme-transition'
import { useBuiltinPlugin } from '@/plugins/context'
import { LiquidGlassButton } from '../../../plugins/builtin/liquid-glass/LiquidGlass'

export function ThemeToggle() {
  const { t } = useTranslation('common')
  const theme = useThemeStore((state) => state.theme)
  const transitionEnabled = useBuiltinPlugin('theme-transition')

  // 新主题从按钮中心向外扩散；键盘触发时同样以按钮为起点
  const handleClick = (event: React.MouseEvent<HTMLButtonElement>) => {
    if (!transitionEnabled) { useThemeStore.getState().toggleTheme(); return }
    const rect = event.currentTarget.getBoundingClientRect()
    toggleThemeWithTransition({ x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 })
  }

  return (
    <LiquidGlassButton
      type="button"
      onClick={handleClick}
      className="btn btn-sm btn-ghost inline-flex h-11 w-11 min-h-11 min-w-11 items-center justify-center p-2"
      aria-label={theme === 'light' ? t('nav.toggleDarkMode') : t('nav.toggleLightMode')}
      title={theme === 'light' ? t('nav.toggleDarkMode') : t('nav.toggleLightMode')}
    >
      {theme === 'light' ? (
        <svg
          className="w-4 h-4"
          fill="currentColor"
          viewBox="0 0 20 20"
          xmlns="http://www.w3.org/2000/svg"
        >
          <path d="M17.293 13.293A8 8 0 016.707 2.707a8.001 8.001 0 1010.586 10.586z" />
        </svg>
      ) : (
        <svg
          className="w-4 h-4"
          fill="currentColor"
          viewBox="0 0 20 20"
          xmlns="http://www.w3.org/2000/svg"
        >
          <path
            fillRule="evenodd"
            d="M10 2a1 1 0 011 1v1a1 1 0 11-2 0V3a1 1 0 011-1zm4 8a4 4 0 11-8 0 4 4 0 018 0zm-.464 4.95l.707.707a1 1 0 001.414-1.414l-.707-.707a1 1 0 00-1.414 1.414zm2.12-10.607a1 1 0 010 1.414l-.706.707a1 1 0 11-1.414-1.414l.707-.707a1 1 0 011.414 0zM17 11a1 1 0 100-2h-1a1 1 0 100 2h1zm-7 4a1 1 0 011 1v1a1 1 0 11-2 0v-1a1 1 0 011-1zM5.05 6.464A1 1 0 106.465 5.05l-.708-.707a1 1 0 00-1.414 1.414l.707.707zm1.414 8.486l-.707.707a1 1 0 01-1.414-1.414l.707-.707a1 1 0 011.414 1.414zM4 11a1 1 0 100-2H3a1 1 0 000 2h1z"
            clipRule="evenodd"
          />
        </svg>
      )}
    </LiquidGlassButton>
  )
}
