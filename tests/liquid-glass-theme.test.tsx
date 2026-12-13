import registry from '../plugins/builtins.json'
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { renderToStaticMarkup } from 'react-dom/server'
import {
  DEFAULT_LIQUID_GLASS_CONFIG,
  LIQUID_GLASS_DISPERSION_RANGE,
  LIQUID_GLASS_FROST_RANGE,
  LIQUID_GLASS_REFRACTION_RANGE,
  LIQUID_GLASS_SATURATION_RANGE,
  resolveLiquidGlassConfig,
} from '../plugins/builtin/liquid-glass/settings'
import { LiquidGlassPreviewStage } from '../plugins/builtin/liquid-glass/LiquidGlassPreviewStage'
import { ThemeSettingsTab } from '../src/components/settings/tabs/ThemeSettingsTab'
import { getBuiltinNavigation } from '../src/plugins/navigation'
import zhSettings from '../src/i18n/locales/zh-CN/settings.json'
import enSettings from '../src/i18n/locales/en/settings.json'
import zhPlugins from '../src/i18n/locales/zh-CN/plugins.json'
import enPlugins from '../src/i18n/locales/en/plugins.json'

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8')

describe('液态玻璃主题的选项与接入', () => {
  it('新旧液态玻璃光学、材质与节奏参数均可正确读取和钳位', () => {
    expect(resolveLiquidGlassConfig()).toEqual(DEFAULT_LIQUID_GLASS_CONFIG)
    expect(
      resolveLiquidGlassConfig({
        droplet: false,
        highlight: false,
        lens: false,
        frost: 26,
        fusion: 140,
        dispersion: 70,
        saturation: 160,
        background: 'mesh',
        material: 'tinted',
        tempo: 'quick',
        bendMode: 'radial',
      })
    ).toEqual({
      elastic: false,
      highlight: false,
      lens: false,
      frost: 26,
      refraction: 140,
      dispersion: 70,
      saturation: 160,
      background: 'mesh',
      material: 'tinted',
      tempo: 'quick',
      bendMode: 'radial',
    })
    expect(resolveLiquidGlassConfig({ background: 'ambient' }).background).toBe('ambient')
    expect(resolveLiquidGlassConfig({ background: 'solid' }).background).toBe('solid')
    expect(resolveLiquidGlassConfig({ background: 'invalid' }).background).toBe('solid')
    expect(DEFAULT_LIQUID_GLASS_CONFIG.background).toBe('solid')
    expect(
      resolveLiquidGlassConfig({
        droplet: 'no',
        frost: Number.NaN,
        fusion: '120',
        material: 'glass',
        tempo: 'fast',
        bendMode: 'cone',
      })
    ).toEqual(DEFAULT_LIQUID_GLASS_CONFIG)
    expect(
      resolveLiquidGlassConfig({ frost: 999, fusion: 0, dispersion: 500, saturation: 10 })
    ).toMatchObject({
      frost: LIQUID_GLASS_FROST_RANGE.max,
      refraction: LIQUID_GLASS_REFRACTION_RANGE.min,
      dispersion: LIQUID_GLASS_DISPERSION_RANGE.max,
      saturation: LIQUID_GLASS_SATURATION_RANGE.min,
    })
  })

  it('前端默认值与内置清单的设置结构一致', () => {
    const { settings, preference, exclusive } = registry.theme['liquid-glass']
    const {
      elastic,
      highlight,
      lens,
      frost,
      refraction,
      dispersion,
      saturation,
      background,
      material,
      tempo,
      bendMode,
    } = DEFAULT_LIQUID_GLASS_CONFIG
    expect(
      Object.fromEntries(
        Object.entries(settings.properties).map(([name, field]) => [name, field.default])
      )
    ).toEqual({
      droplet: elastic,
      highlight,
      lens,
      frost,
      fusion: refraction,
      dispersion,
      saturation,
      background,
      material,
      tempo,
      bendMode,
    })
    expect(settings.properties.frost).toMatchObject({
      minimum: LIQUID_GLASS_FROST_RANGE.min,
      maximum: LIQUID_GLASS_FROST_RANGE.max,
    })
    expect(settings.properties.fusion).toMatchObject({
      minimum: LIQUID_GLASS_REFRACTION_RANGE.min,
      maximum: LIQUID_GLASS_REFRACTION_RANGE.max,
    })
    expect(settings.properties.dispersion).toMatchObject({
      minimum: LIQUID_GLASS_DISPERSION_RANGE.min,
      maximum: LIQUID_GLASS_DISPERSION_RANGE.max,
    })
    expect(settings.properties.saturation).toMatchObject({
      minimum: LIQUID_GLASS_SATURATION_RANGE.min,
      maximum: LIQUID_GLASS_SATURATION_RANGE.max,
    })
    expect(preference).toBe('experimental_liquid_glass_theme_enabled')
    expect(exclusive).toBe('interface-theme')
    expect(getBuiltinNavigation('markvault.liquid-glass')).toEqual({
      category: 'appearance',
      section: 'theme',
      picker: true,
    })
  })

  it('备用磨砂在玻璃渲染成功以后才被移除', () => {
    const css = read('../plugins/builtin/liquid-glass/style.css')
    expect(css).toContain('--lg-filter: blur(var(--lg-frost))')
    expect(css).toContain("data-lg-background='solid'")
    expect(css).toContain('background-image: none')
    // 卡片纯色底只属于纯色背景模式，氛围渐变模式保留原有卡片外观。
    expect(css).toMatch(
      /\[data-lg-background='solid'\]\s+:is\(\.bookmark-card, \.bookmark-list-item\) \{\s+background: var\(--lg-tile\)/
    )
    expect(css).not.toMatch(
      /:root\[data-experimental-ui='liquid-glass'\] :is\(\.bookmark-card, \.bookmark-list-item\) \{\s+background: var\(--lg-tile\)/
    )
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

  it('明暗模式使用上游文档的页面底色，并随配色方案同步图标背景色', () => {
    const css = read('../plugins/builtin/liquid-glass/style.css')
    expect(css).toContain('--background: #fbfbfc')
    expect(css).toContain('--background: #08090a')
    expect(css).toMatch(/body \{\s*background: var\(--background\)/)
    expect(css).toContain("data-lg-background='ambient'")
    expect(css).toContain(":not([data-color-theme='default'])")
    expect(css).toContain("data-custom-icon-bg='on'")
    expect(css).toContain('--palette-icon-bg')
  })

  it('左右侧停靠导航栏与顶部保持一致的圆弧边角，且玻璃表面固定着色高度', () => {
    const layoutCss = read('../src/styles/workspace-layout.css')
    expect(layoutCss).toContain('--workspace-sidebar-inset: 0.75rem')
    expect(layoutCss).toMatch(/\.workspace-shell--side > \.shell-header \{[^}]*border-radius: 1\.5rem/s)
    expect(layoutCss).not.toMatch(/\.workspace-shell--side > \.shell-header \{[^}]*border-radius: 0/s)
    const headerSource = read('../src/components/layout/ShellHeader.tsx')
    expect(headerSource).toContain('<LiquidGlassSurface restHeight={80} />')
  })

  it('明暗切换同步刷新 WebGL 玻璃画布，导航栏与工具栏中性按钮使用统一玻璃颜色', () => {
    const engineSource = read('../plugins/builtin/liquid-glass/vendor/engine.ts')
    const transitionSource = read('../plugins/builtin/theme-transition/transition.ts')
    const popupSource = read('../plugins/builtin/liquid-glass/vendor/glass-popup.tsx')
    const glassCss = read('../plugins/builtin/liquid-glass/style.css')
    expect(transitionSource).toContain('markvault:theme-sync')
    expect(engineSource).toContain('markvault:theme-sync')
    expect(engineSource).toContain('flushNow')
    expect(popupSource).toContain("getPropertyValue('--glass-tint')")
    expect(glassCss).toMatch(/\.lg-menu-anchor \{[^}]*--glass-tint: var\(--lg-glass-color\)/s)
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
      expect(locale.liquidGlass.preview.label).toBeTruthy()
      expect(locale.settingsOptions['liquid-glass'].background.mesh).toBeTruthy()
      expect(locale.settingsOptions['liquid-glass'].material.auto).toBeTruthy()
      expect(locale.settingsOptions['liquid-glass'].tempo.quick).toBeTruthy()
      expect(locale.settingsOptions['liquid-glass'].bendMode.radial).toBeTruthy()
    }
    const stageHtml = renderToStaticMarkup(<LiquidGlassPreviewStage hasDraft />)
    expect(stageHtml).toContain('lg-preview-stage')
    expect(stageHtml).toContain('data-glass-option')
    expect(stageHtml).toContain('data-glass-highlight')
  })
})
