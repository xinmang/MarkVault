import { createContext, useContext } from 'react'
import type { LiquidGlassConfig } from './settings'

type LiquidGlassTheme = LiquidGlassConfig & { animated: boolean; webgl: boolean }

export const LiquidGlassContext = createContext<LiquidGlassTheme | null>(null)

export function useLiquidGlassTheme() {
  return useContext(LiquidGlassContext)
}
