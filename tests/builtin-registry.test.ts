import { describe, expect, it } from 'vitest'
import registry from '../plugins/builtins.json'
import {
  builtinModes,
  getBuiltin,
  hasBuiltinSection,
  INTERFACE_THEMES,
  isInterfaceTheme,
} from '../src/plugins/builtins'
import {
  DEFAULT_THEME_PREFERENCES,
  FALLBACK_THEME,
  preferredTheme,
  THEME_PREFERENCE_KEYS,
  themeChanges,
} from '../src/plugins/interface-themes'
import { builtinOrder, featureSettingsPath, getBuiltinNavigation } from '../src/plugins/navigation'

describe('界面主题偏好', () => {
  const allOff = Object.fromEntries(THEME_PREFERENCE_KEYS.map((key) => [key, false]))

  it('切换主题时显式关闭其余偏好，保存后能读回所选主题', () => {
    for (const { id, preference } of INTERFACE_THEMES) {
      if (!preference) continue
      const changes = themeChanges(id)
      expect(changes).toEqual({ ...allOff, [preference]: true })
      expect(preferredTheme(changes)).toBe(id)
    }
  })

  it('旧数据同时启用多个主题时按原优先级跳过不可用项', () => {
    // 固定旧账号保存的字段，避免清单改名或重排时测试也跟着变。
    const legacy = {
      experimental_vibehub_theme_enabled: true,
      experimental_uiux_pro_theme_enabled: true,
      experimental_ascii_theme_enabled: true,
      experimental_liquid_glass_theme_enabled: true,
    }
    const unavailable = new Set<string>()
    for (const expected of ['liquid-glass', 'ascii', 'uiux-pro', 'vibehub']) {
      expect(preferredTheme(legacy, (id) => !unavailable.has(id))).toBe(expected)
      unavailable.add(expected)
    }
    expect(preferredTheme(legacy, () => false)).toBeUndefined()
  })

  it('默认界面和独立保存的经典兜底主题都清空主题偏好', () => {
    expect(FALLBACK_THEME.id).toBe('classic')
    expect(DEFAULT_THEME_PREFERENCES).toEqual(allOff)
    expect(themeChanges('default')).toEqual(allOff)
    expect(themeChanges('classic')).toEqual(allOff)
    expect(preferredTheme(allOff)).toBeUndefined()
  })
})

describe('内置插件登记与导航', () => {
  it('共享清单的短 ID 能通过完整插件 ID 定位到原分区', () => {
    for (const [section, entries] of Object.entries(registry)) {
      expect(hasBuiltinSection(section)).toBe(true)
      for (const id of Object.keys(entries)) {
        expect(getBuiltin(`markvault.${id}`)).toMatchObject({ id, section })
      }
    }
  })

  it('主题选择器只定位分区，独立配色条目还需展开', () => {
    expect(featureSettingsPath('markvault.classic')).toBe('/settings/general?section=theme')
    expect(featureSettingsPath('markvault.palettes')).toBe(
      '/settings/general?section=theme&plugin=markvault.palettes'
    )
    expect(isInterfaceTheme('markvault.home-reader')).toBe(false)
  })

  it('未知插件没有导航且排在已登记项之后，原型属性不算分区', () => {
    const unknown = 'markvault.unknown'
    expect(getBuiltinNavigation(unknown)).toBeUndefined()
    expect(builtinOrder(unknown)).toBeGreaterThan(builtinOrder('markvault.tab-compact'))
    expect(hasBuiltinSection('constructor')).toBe(false)
  })

  it('标签热度归属增强功能，同前缀的标签布局不包含它', () => {
    expect(getBuiltinNavigation('markvault.tag-heat')?.section).toBe('enhancements')
    expect(builtinModes('tag')).toContain('cloud')
    expect(builtinModes('tag')).not.toContain('heat')
  })

  it('标签页组版式 tabs 与布局 tab 分开选择', () => {
    expect(builtinModes('tabs')).toContain('wall')
    expect(builtinModes('tabs')).not.toContain('board')
    expect(builtinModes('tab')).toContain('board')
    expect(builtinModes('tab')).not.toContain('wall')
  })
})
