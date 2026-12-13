/** 液态玻璃设置，保存时沿用插件原有的键，并扩展上游光学与交互节奏参数。 */
export const LIQUID_GLASS_FROST_RANGE = { min: 4, max: 40 } as const
export const LIQUID_GLASS_REFRACTION_RANGE = { min: 40, max: 160 } as const
export const LIQUID_GLASS_DISPERSION_RANGE = { min: 0, max: 100 } as const
export const LIQUID_GLASS_SATURATION_RANGE = { min: 80, max: 200 } as const

export type LiquidGlassBackground = 'ambient' | 'mesh' | 'solid'
export type LiquidGlassMaterial = 'auto' | 'clear' | 'tinted'
export type LiquidGlassTempo = 'default' | 'quick'
export type LiquidGlassBendMode = 'bezel' | 'edge' | 'radial'

export interface LiquidGlassConfig {
  elastic: boolean
  highlight: boolean
  lens: boolean
  frost: number
  refraction: number
  dispersion: number
  saturation: number
  background: LiquidGlassBackground
  material: LiquidGlassMaterial
  tempo: LiquidGlassTempo
  bendMode: LiquidGlassBendMode
}

export const DEFAULT_LIQUID_GLASS_CONFIG: LiquidGlassConfig = {
  elastic: true,
  highlight: true,
  lens: true,
  frost: 18,
  refraction: 100,
  dispersion: 42,
  saturation: 125,
  background: 'solid',
  material: 'auto',
  tempo: 'default',
  bendMode: 'bezel',
}

const clampInteger = (value: unknown, range: { min: number; max: number }, fallback: number) =>
  typeof value === 'number' && Number.isFinite(value)
    ? Math.round(Math.min(range.max, Math.max(range.min, value)))
    : fallback

const pickEnum = <T extends string>(value: unknown, allowed: readonly T[], fallback: T): T =>
  typeof value === 'string' && (allowed as readonly string[]).includes(value)
    ? (value as T)
    : fallback

export function resolveLiquidGlassConfig(raw?: Record<string, unknown> | null): LiquidGlassConfig {
  const defaults = DEFAULT_LIQUID_GLASS_CONFIG
  return {
    elastic: typeof raw?.droplet === 'boolean' ? raw.droplet : defaults.elastic,
    highlight: typeof raw?.highlight === 'boolean' ? raw.highlight : defaults.highlight,
    lens: typeof raw?.lens === 'boolean' ? raw.lens : defaults.lens,
    frost: clampInteger(raw?.frost, LIQUID_GLASS_FROST_RANGE, defaults.frost),
    refraction: clampInteger(raw?.fusion, LIQUID_GLASS_REFRACTION_RANGE, defaults.refraction),
    dispersion: clampInteger(raw?.dispersion, LIQUID_GLASS_DISPERSION_RANGE, defaults.dispersion),
    saturation: clampInteger(raw?.saturation, LIQUID_GLASS_SATURATION_RANGE, defaults.saturation),
    background: pickEnum(raw?.background, ['ambient', 'mesh', 'solid'] as const, defaults.background),
    material: pickEnum(raw?.material, ['auto', 'clear', 'tinted'] as const, defaults.material),
    tempo: pickEnum(raw?.tempo, ['default', 'quick'] as const, defaults.tempo),
    bendMode: pickEnum(raw?.bendMode, ['bezel', 'edge', 'radial'] as const, defaults.bendMode),
  }
}
