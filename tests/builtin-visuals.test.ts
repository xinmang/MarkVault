import { describe, expect, it } from 'vitest'
import {
  DEFAULT_VISUAL_FEATURES,
  resolveVisualPreferences,
} from '../plugins/builtin/visuals/preferences'

const available = () => true

describe('内置视觉偏好', () => {
  it('没有账号上下文时给本机背景保留选择权，不自动运行文档动效', () => {
    expect(DEFAULT_VISUAL_FEATURES.oceanBackground).toBeNull()
    expect(DEFAULT_VISUAL_FEATURES.motion).toMatchObject({ enabled: true, active: false })
    const { features } = resolveVisualPreferences({}, available, false, 'dolphins')
    expect(features).toEqual({
      ...DEFAULT_VISUAL_FEATURES,
      motion: { ...DEFAULT_VISUAL_FEATURES.motion, active: true },
      oceanBackground: 'dolphins',
    })
  })

  it('旧主题开关只映射到唯一可用的主题，停用光标不改变主题', () => {
    const preferences = {
      experimental_vibehub_theme_enabled: true,
      experimental_ascii_theme_enabled: true,
      experimental_liquid_glass_theme_enabled: true,
    }
    const disabled = new Set(['liquid-glass', 'cursor'])
    const resolve = () =>
      resolveVisualPreferences(preferences, (id) => !disabled.has(id), false, 'off')
    expect(resolve()).toMatchObject({
      theme: 'ascii',
      features: {
        vibeHubTheme: { enabled: false },
        uiUxProTheme: { enabled: false },
        asciiTheme: { enabled: true },
        liquidGlassTheme: { enabled: false },
      },
    })
    disabled.add('ascii')
    expect(resolve()).toMatchObject({ theme: 'vibehub', cursor: false })
  })

  it('安全模式保留用户参数，停用主题、动效、背景和浏览增强', () => {
    const preferences = Object.freeze({
      experimental_ascii_theme_enabled: true,
      experimental_tag_heat_enabled: true,
      experimental_tag_heat_intensity: 0,
      experimental_url_privacy_enabled: true,
      experimental_url_privacy_strength: 9,
      experimental_hover_card_enabled: true,
      experimental_hover_card_delay: 0,
      motion_enabled: true,
    })
    const { theme, cursor, features } = resolveVisualPreferences(
      preferences,
      () => false,
      false,
      'mixed'
    )
    expect(theme).toBeUndefined()
    expect(cursor).toBe(false)
    expect(features).toMatchObject({
      defaultBookmarkIcon: 'letter',
      oceanBackground: 'off',
      motion: { enabled: false, active: false },
      tagHeat: { enabled: false, intensity: 0 },
      urlPrivacy: { enabled: false, strength: 9 },
      hoverCard: { enabled: false, delay: 0 },
    })
    expect(
      resolveVisualPreferences(preferences, available, false, 'mixed').features.hoverCard.enabled
    ).toBe(true)
  })

  it('减少动态保留动效总开关和静态背景，预览切换范围不改写账号设置', () => {
    const saved = { ocean_background_scope: 'account', ocean_background: 'sharks' } as const
    const preview = { ...saved, ocean_background_scope: 'browser', motion_enabled: false } as const
    expect(resolveVisualPreferences(preview, available, false, 'mixed').features).toMatchObject({
      oceanBackground: 'mixed',
      motion: { enabled: false, active: false },
    })
    expect(resolveVisualPreferences(saved, available, true, 'mixed').features).toMatchObject({
      oceanBackground: 'sharks',
      motion: { enabled: true, active: false, reducedMotion: true },
    })
  })
})
