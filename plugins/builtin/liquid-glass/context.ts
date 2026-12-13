import { createContext, useContext } from 'react'
import type { LiquidGlassConfig } from './settings'

export type LiquidGlassTheme = LiquidGlassConfig & { animated: boolean; webgl: boolean }

export const LiquidGlassContext = createContext<LiquidGlassTheme | null>(null)

export const LiquidGlassDraftContext = createContext<
  ((draft: Record<string, unknown> | null) => void) | null
>(null)

export function useLiquidGlassTheme() {
  return useContext(LiquidGlassContext)
}

export function useSetLiquidGlassDraft() {
  return useContext(LiquidGlassDraftContext)
}
