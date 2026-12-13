import { THEME_SCOPES, type PluginContribution, type ThemeScope } from '@shared/plugin-types'
import { validThemeTokens } from '@shared/plugin-manifest'

const targets: Record<ThemeScope, string> = {
  cards: '.bookmark-card, .bookmark-list-item',
  buttons: '.btn',
  tags: '.tag-item, .bookmark-tag-chip',
  navigation: '.shell-header, .mobile-bottom-nav',
}

/** 只使用宿主选择器，设计变量逐项交给 CSSOM，避免将插件内容拼接成样式表。 */
export function applyCommunityTheme(contributions: PluginContribution[]) {
  const root = document.documentElement.style
  const previous = new Map<string, { value: string; priority: string }>()
  const sheet = document.createElement('style')
  for (const c of contributions) {
    if (c.kind !== 'theme') continue
    if (validThemeTokens(c.tokens)) {
      for (const [key, value] of Object.entries(c.tokens)) {
        if (!previous.has(key))
          previous.set(key, {
            value: root.getPropertyValue(key),
            priority: root.getPropertyPriority(key),
          })
        root.setProperty(key, value)
      }
    }
    for (const scope of THEME_SCOPES) {
      const tokens = c.scopes?.[scope]
      if (!validThemeTokens(tokens)) continue
      if (!sheet.isConnected) document.head.append(sheet)
      const css = sheet.sheet
      if (!css) continue
      const index = css.insertRule(`.themed-root :is(${targets[scope]}) {}`, css.cssRules.length)
      const rule = css.cssRules[index] as CSSStyleRule
      for (const [key, value] of Object.entries(tokens)) rule.style.setProperty(key, value)
    }
  }
  return () => {
    sheet.remove()
    for (const [key, { value, priority }] of previous) {
      if (value) root.setProperty(key, value, priority)
      else root.removeProperty(key)
    }
  }
}
