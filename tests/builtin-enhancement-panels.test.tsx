import type { ComponentType } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import i18next from 'i18next'
import { I18nextProvider } from 'react-i18next'
import { beforeAll, describe, expect, it } from 'vitest'
import { HoverCardPanel } from '../plugins/builtin/settings/HoverCardPanel'
import { TagHeatPanel } from '../plugins/builtin/settings/TagHeatPanel'
import { UrlPrivacyPanel } from '../plugins/builtin/settings/UrlPrivacyPanel'
import type { BuiltinPanelProps } from '../plugins/builtin/settings/types'
import en from '../src/i18n/locales/en/settings.json'
import zh from '../src/i18n/locales/zh-CN/settings.json'

const languages = { 'zh-CN': zh, en }
const panels = { tagHeat: TagHeatPanel, urlPrivacy: UrlPrivacyPanel, hoverCard: HoverCardPanel }
type Options = Pick<BuiltinPanelProps, 'preferences' | 'onChange'>

// 插件宿主决定是否展示面板，旧的启用偏好不应隐藏选项。
const preferences = {
  experimental_tag_heat_enabled: false,
  experimental_tag_heat_style: 'liquid',
  experimental_tag_heat_effect: 'auto',
  experimental_tag_heat_color: '#abcdef',
  experimental_tag_heat_intensity: 65,
  experimental_url_privacy_enabled: false,
  experimental_url_privacy_effect: 'blur',
  experimental_url_privacy_strength: 4,
  experimental_hover_card_enabled: false,
  experimental_hover_card_theme: 'arcane',
  experimental_hover_card_effect: 'auto',
  experimental_hover_card_accent_color: '#123abc',
  experimental_hover_card_intensity: 80,
  experimental_hover_card_size: 125,
  experimental_hover_card_delay: 600,
  experimental_hover_card_advanced_clicks: 8,
  experimental_hover_card_collector_clicks: 30,
  experimental_hover_card_secret_clicks: 80,
  experimental_hover_card_shuffle_enabled: true,
} as Options['preferences']

describe.each(Object.entries(languages))('增强功能设置（%s）', (lng, settings) => {
  const i18n = i18next.createInstance()
  const { tagHeat, urlPrivacy, hoverCard } = settings.experimental
  beforeAll(async () => {
    await i18n.init({ lng, fallbackLng: false, resources: { [lng]: { settings } } })
  })

  function render(Panel: ComponentType<Options>, updates: Partial<Options['preferences']> = {}) {
    return renderToStaticMarkup(
      <I18nextProvider i18n={i18n}>
        <Panel preferences={{ ...preferences, ...updates }} onChange={() => {}} />
      </I18nextProvider>
    )
  }

  it.each(Object.entries(panels))('%s 只显示自己的选项，不重复显示启用开关', (name, Panel) => {
    const html = render(Panel)
    const labels = {
      tagHeat: tagHeat.style,
      urlPrivacy: urlPrivacy.effect,
      hoverCard: hoverCard.theme,
    }
    for (const [id, label] of Object.entries(labels)) {
      expect(html.includes(`>${label}<`)).toBe(id === name)
    }
    expect(html).toContain(settings.experimental.preview)
    expect(html.match(/type="checkbox"/g) ?? []).toHaveLength(name === 'hoverCard' ? 1 : 0)
  })

  it('仅稀有度模式显示特效选项，自动预览按热度分级', () => {
    const liquid = render(TagHeatPanel)
    expect(liquid).not.toContain(tagHeat.effect)
    expect(liquid.match(/tag-liquid-fill/g)).toHaveLength(4)
    const rarity = render(TagHeatPanel, { experimental_tag_heat_style: 'rarity' })
    expect(rarity).toContain(tagHeat.effect)
    expect(rarity).toContain('--tag-heat-color:#abcdef')
    for (const effect of ['none', 'foil', 'diamond', 'galaxy']) {
      expect(rarity).toContain(`tag-heat-card--effect-${effect}`)
    }
  })

  it('模糊和马赛克使用设定强度，实心遮罩不输出示例网址', () => {
    expect(render(UrlPrivacyPanel)).toContain('--url-privacy-blur:3.2px')
    expect(render(UrlPrivacyPanel, { experimental_url_privacy_effect: 'mosaic' })).toContain(
      '--url-privacy-block-size:7px'
    )
    const mask = render(UrlPrivacyPanel, { experimental_url_privacy_effect: 'mask' })
    expect(mask).toContain('url-privacy-mask')
    expect(mask).not.toContain('private.example.com')
  })

  it('悬停卡保留主题、自动特效、相邻点击阈值约束和洗牌开关', () => {
    const html = render(HoverCardPanel)
    expect(html).toContain(hoverCard.previewTitle)
    expect(html).toContain('bookmark-tcg-card--arcane')
    expect(html).toContain('bookmark-tcg-card--effect-galaxy')
    expect(html).toContain('--tcg-intensity:0.8')
    expect(html).toContain('max-width:350px')
    expect(html).toContain('600 ms')
    expect(html).toMatch(/id="hover-advanced-clicks"[^>]*min="1" max="29"/)
    expect(html).toMatch(/id="hover-collector-clicks"[^>]*min="9" max="79"/)
    expect(html).toMatch(/id="hover-secret-clicks"[^>]*min="31" max="100000"/)
    expect(html).toContain(hoverCard.shuffle.title)
    expect(html).toMatch(/type="checkbox"[^>]*checked=""/)
  })
})
