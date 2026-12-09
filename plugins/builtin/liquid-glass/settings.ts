/** 液态玻璃设置，保存时沿用插件原有的键。 */
export const LIQUID_GLASS_FROST_RANGE = { min: 4, max: 40 } as const
export const LIQUID_GLASS_REFRACTION_RANGE = { min: 40, max: 160 } as const

export const DEFAULT_LIQUID_GLASS_CONFIG = {
  elastic: true,
  highlight: true,
  frost: 18,
  refraction: 100,
  background: 'ambient' as const,
}

export type LiquidGlassBackground = 'ambient' | 'solid'
export type LiquidGlassConfig = Omit<typeof DEFAULT_LIQUID_GLASS_CONFIG, 'background'> & {
  background: LiquidGlassBackground
}

const clampInteger = (value: unknown, range: { min: number; max: number }, fallback: number) =>
  typeof value === 'number' && Number.isFinite(value)
    ? Math.round(Math.min(range.max, Math.max(range.min, value)))
    : fallback

export function resolveLiquidGlassConfig(raw?: Record<string, unknown> | null): LiquidGlassConfig {
  const defaults = DEFAULT_LIQUID_GLASS_CONFIG
  return {
    elastic: typeof raw?.droplet === 'boolean' ? raw.droplet : defaults.elastic,
    highlight: typeof raw?.highlight === 'boolean' ? raw.highlight : defaults.highlight,
    frost: clampInteger(raw?.frost, LIQUID_GLASS_FROST_RANGE, defaults.frost),
    refraction: clampInteger(raw?.fusion, LIQUID_GLASS_REFRACTION_RANGE, defaults.refraction),
    background: raw?.background === 'solid' ? 'solid' : defaults.background,
  }
}
