import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { renderToStaticMarkup } from 'react-dom/server'
import {
  DEFAULT_LIQUID_GLASS_CONFIG,
  LIQUID_GLASS_FROST_RANGE,
  LIQUID_GLASS_REFRACTION_RANGE,
  resolveLiquidGlassConfig,
} from '../plugins/builtin/liquid-glass/settings'
import { ThemeSettingsTab } from '../src/components/settings/tabs/ThemeSettingsTab'
import { getBuiltinNavigation } from '../src/plugins/navigation'
import zhSettings from '../src/i18n/locales/zh-CN/settings.json'
import enSettings from '../src/i18n/locales/en/settings.json'
import zhPlugins from '../src/i18n/locales/zh-CN/plugins.json'
import enPlugins from '../src/i18n/locales/en/plugins.json'

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8')

describe('液态玻璃主题的选项与接入', () => {
  it('旧设置的弹性、折射和磨砂数值仍可读取', () => {
    expect(resolveLiquidGlassConfig()).toEqual(DEFAULT_LIQUID_GLASS_CONFIG)
    expect(
      resolveLiquidGlassConfig({ droplet: false, highlight: false, frost: 26, fusion: 140 })
    ).toEqual({ elastic: false, highlight: false, frost: 26, refraction: 140 })
    expect(resolveLiquidGlassConfig({ droplet: 'no', frost: Number.NaN, fusion: '120' })).toEqual(
      DEFAULT_LIQUID_GLASS_CONFIG
    )
    expect(resolveLiquidGlassConfig({ frost: 999, fusion: 0 })).toMatchObject({
      frost: LIQUID_GLASS_FROST_RANGE.max,
      refraction: LIQUID_GLASS_REFRACTION_RANGE.min,
    })
  })

  it('前端默认值与内置清单的设置结构一致', () => {
    const go = read('../plugins/builtins.go')
    const schema = go.slice(go.indexOf('var liquidGlassSettings'), go.indexOf('var builtins'))
    const { elastic, highlight, frost, refraction } = DEFAULT_LIQUID_GLASS_CONFIG
    const defaults = { droplet: elastic, highlight, frost, fusion: refraction }
    for (const [key, value] of Object.entries(defaults)) {
      const line = schema.split('\n').find((item) => item.includes('"' + key + '":'))
      expect(line, key).toMatch(new RegExp('"default":\\s*' + String(value) + '(\\.0)?[,}]'))
    }
    expect(go).toContain(
      'preference: "experimental_liquid_glass_theme_enabled", exclusive: InterfaceThemeGroup, settings: liquidGlassSettings'
    )
    expect(getBuiltinNavigation('markvault.liquid-glass')).toEqual({
      category: 'appearance',
      section: 'theme',
      picker: true,
    })
  })

  it('备用磨砂在玻璃渲染成功以后才被移除', () => {
    const css = read('../plugins/builtin/liquid-glass/style.css')
    expect(css).toContain('--lg-filter: blur(var(--lg-frost))')
    expect(css).toContain('.lg-surface[data-glass-ready]')
    expect(css).toContain('@media (prefers-reduced-transparency: reduce)')
    // 两种过滤声明保持顺序一致，避免正式构建只留下带前缀的写法。
    const filters = [...css.matchAll(/^[ \t]*(-webkit-)?backdrop-filter: (.+);/gm)]
    expect(filters.length).toBeGreaterThan(0)
    expect(filters.length % 2).toBe(0)
    for (let index = 0; index < filters.length; index += 2) {
      expect(filters[index]![1]).toBe('-webkit-')
      expect(filters[index + 1]![1]).toBeUndefined()
      expect(filters[index + 1]![2]).toBe(filters[index]![2])
    }
  })

  it('明暗模式使用上游文档的页面底色', () => {
    const css = read('../plugins/builtin/liquid-glass/style.css')
    expect(css).toContain('--background: #fbfbfc')
    expect(css).toContain('--background: #08090a')
    expect(css).toMatch(/body \{\s*background: var\(--background\)/)
  })

  it('主题设置渲染可选的液态玻璃和静态透镜预览', () => {
    const html = renderToStaticMarkup(
      <ThemeSettingsTab interfaceTheme="liquid-glass" onInterfaceThemeChange={() => undefined} />
    )
    expect(html.match(/type="radio"/g)).toHaveLength(6)
    expect(html).toMatch(/interface-theme-card--selected[^>]*>\s*<input[^>]*value="liquid-glass"/)
    expect(html).toContain('liquid-glass-preview__lens')
    expect(html).not.toContain('<canvas')
    for (const locale of [zhSettings, enSettings]) {
      expect(locale.themeSettings.options['liquid-glass'].title).toBeTruthy()
      expect(locale.themeSettings.options['liquid-glass'].description).toBeTruthy()
    }
    for (const locale of [zhPlugins, enPlugins]) {
      expect(locale.summary['liquid-glass']).toBeTruthy()
      expect(locale.liquidGlass.options).toBeTruthy()
    }
  })
})
