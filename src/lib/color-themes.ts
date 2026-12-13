import type { ColorTheme } from '@/stores/themeStore'

/** 自定义配色的初始值，与内置配色区分开，首次选择“自定义”就能看出变化。 */
export const DEFAULT_CUSTOM_COLOR = '#db2777'

/** 明亮模式下强调色作为文字时对白底的最低对比度（WCAG AA 正文）。 */
const LIGHT_MODE_MIN_CONTRAST = 4.5

/** 只接受标准六位十六进制色值，避免无效浏览器偏好污染主题变量。 */
export function normalizeHexColor(value: unknown): string {
  return typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value)
    ? value.toLowerCase()
    : DEFAULT_CUSTOM_COLOR
}

/** 规范化可选的六位十六进制色值，无效或未设置时返回 null（沿用当前配色方案）。 */
export function normalizeOptionalHexColor(value: unknown): string | null {
  return typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value) ? value.toLowerCase() : null
}

const toChannels = (color: string) =>
  [1, 3, 5].map((offset) => parseInt(color.slice(offset, offset + 2), 16))

/** 按 WCAG 公式计算相对亮度，输入须为已规范化的六位色值。 */
function relativeLuminance(color: string): number {
  const [r, g, b] = toChannels(color).map((value) => {
    const channel = value / 255
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
  })
  return r! * 0.2126 + g! * 0.7152 + b! * 0.0722
}

/** 为自定义强调色选择对比度更清晰的文字颜色。 */
export function getReadableForeground(value: unknown): string {
  return relativeLuminance(normalizeHexColor(value)) > 0.179 ? '#11151c' : '#ffffff'
}

/** 明亮模式下按比例压暗过浅的强调色，保持色相，使其作为文字时对白底至少达到 4.5:1。 */
export function getLightModeAccent(value: unknown): string {
  const channels = toChannels(normalizeHexColor(value))
  for (let step = 0; step <= 20; step++) {
    const factor = 1 - step * 0.05
    const candidate =
      '#' +
      channels
        .map((channel) =>
          Math.round(channel * factor)
            .toString(16)
            .padStart(2, '0')
        )
        .join('')
    if (1.05 / (relativeLuminance(candidate) + 0.05) >= LIGHT_MODE_MIN_CONTRAST) return candidate
  }
  return '#000000'
}

/** 页头与插件配置共用配色选项，避免名称、色样和可选值不一致。 */
export const COLOR_THEME_OPTIONS: Array<{ id: ColorTheme; swatch: string }> = [
  { id: 'default', swatch: '#52525b' },
  { id: 'blue', swatch: '#1e40d8' },
  { id: 'green', swatch: '#15803d' },
  { id: 'orange', swatch: '#c2410c' },
  { id: 'violet', swatch: '#7c3aed' },
  { id: 'custom', swatch: DEFAULT_CUSTOM_COLOR },
]
