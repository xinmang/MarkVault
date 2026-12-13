import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  COLOR_THEME_OPTIONS,
  DEFAULT_CUSTOM_COLOR,
  getLightModeAccent,
  getReadableForeground,
  normalizeHexColor,
  normalizeOptionalHexColor,
} from '../src/lib/color-themes'

/** 按 WCAG 公式计算对白底的对比度，用于校验压暗结果。 */
function contrastOnWhite(color: string) {
  const [r, g, b] = [1, 3, 5].map((offset) => {
    const channel = parseInt(color.slice(offset, offset + 2), 16) / 255
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
  })
  return 1.05 / (r! * 0.2126 + g! * 0.7152 + b! * 0.0722 + 0.05)
}

describe('自定义配色', () => {
  it('仅保留标准六位十六进制色值', () => {
    expect(normalizeHexColor('#A1B2C3')).toBe('#a1b2c3')
    expect(normalizeHexColor('#abc')).toBe(DEFAULT_CUSTOM_COLOR)
    expect(normalizeHexColor('red')).toBe(DEFAULT_CUSTOM_COLOR)
    expect(normalizeOptionalHexColor('#0EA5E9')).toBe('#0ea5e9')
    expect(normalizeOptionalHexColor('#abc')).toBeNull()
    expect(normalizeOptionalHexColor(null)).toBeNull()
    expect(normalizeOptionalHexColor(undefined)).toBeNull()
  })

  it('默认自定义色与内置配色不重复，首次选择即可看出变化', () => {
    const builtin = COLOR_THEME_OPTIONS.filter((option) => option.id !== 'custom')
    expect(builtin.map((option) => option.swatch)).not.toContain(DEFAULT_CUSTOM_COLOR)
  })

  it('经典主题的基础变量覆盖自定义配色，弹层与边框不会缺失', () => {
    const css = readFileSync(
      new URL('../plugins/builtin/classic/style.css', import.meta.url),
      'utf8'
    )
    expect(css).toMatch(
      /:root\[data-color-theme='custom'\],\s+:root:not\(\[data-color-theme\]\) \{/
    )
    expect(css).toMatch(
      /:root\[data-color-theme='custom'\]\[data-theme='dark'\],\s+:root:not\(\[data-color-theme\]\)\[data-theme='dark'\] \{/
    )
  })

  it('按强调色亮度选择可读的前景文字', () => {
    expect(getReadableForeground('#112244')).toBe('#ffffff')
    expect(getReadableForeground('#ffff00')).toBe('#11151c')
  })

  it('明亮模式压暗过浅的强调色，已足够深的颜色保持不变', () => {
    for (const color of ['#ffff00', '#aabbcc', '#ffffff', '#7fffd4']) {
      const accent = getLightModeAccent(color)
      expect(accent).not.toBe(color)
      expect(contrastOnWhite(accent)).toBeGreaterThanOrEqual(4.5)
    }
    expect(getLightModeAccent('#1e40d8')).toBe('#1e40d8')
    expect(getLightModeAccent(DEFAULT_CUSTOM_COLOR)).toBe(DEFAULT_CUSTOM_COLOR)
    expect(getLightModeAccent('invalid')).toBe(DEFAULT_CUSTOM_COLOR)
  })
})
