import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import type { UserPreferences } from '@/lib/types'
import { useMediaQuery } from '@/hooks/useMediaQuery'
import { useThemeStore } from '@/stores/themeStore'
import { useBuiltinAvailability } from '@/plugins/context'
import { BuiltinVisuals } from '../../plugins/builtin/visuals/registry'
import {
  DEFAULT_VISUAL_FEATURES,
  resolveVisualPreferences,
  type VisualFeatures,
} from '../../plugins/builtin/visuals/preferences'

export type { HoverCardFeature, MotionFeature } from '../../plugins/builtin/visuals/preferences'

const ExperimentalFeaturesContext = createContext<VisualFeatures>(DEFAULT_VISUAL_FEATURES)

export type AppearancePreview = Pick<
  UserPreferences,
  'motion_enabled' | 'ocean_background' | 'ocean_background_scope'
>
type AppearancePreviewSetter = (preview: Partial<AppearancePreview> | null) => void
const AppearancePreviewContext = createContext<AppearancePreviewSetter | null>(null)

interface ExperimentalFeaturesProviderProps {
  preferences?: Partial<UserPreferences>
  applyThemeToDocument?: boolean
  children: ReactNode
}

export function ExperimentalFeaturesProvider({
  preferences,
  applyThemeToDocument = false,
  children,
}: ExperimentalFeaturesProviderProps) {
  const reducedMotion = useMediaQuery('(prefers-reduced-motion: reduce)')
  const available = useBuiltinAvailability()
  const browserOcean = useThemeStore((state) => state.oceanBackground)
  // 动效与账号海洋设置共用草稿，离开设置页后恢复已保存的值。
  const [appearancePreview, setAppearancePreview] = useState<Partial<AppearancePreview> | null>(
    null
  )
  const state = useMemo(
    () =>
      resolveVisualPreferences(
        { ...preferences, ...appearancePreview },
        available,
        reducedMotion,
        browserOcean
      ),
    [preferences, appearancePreview, available, reducedMotion, browserOcean]
  )

  return (
    <ExperimentalFeaturesContext.Provider value={state.features}>
      <AppearancePreviewContext.Provider value={setAppearancePreview}>
        <BuiltinVisuals state={state} applyThemeToDocument={applyThemeToDocument}>
          {children}
        </BuiltinVisuals>
      </AppearancePreviewContext.Provider>
    </ExperimentalFeaturesContext.Provider>
  )
}

// Provider 与 Hook 必须共享同一个 Context 实例。
// eslint-disable-next-line react-refresh/only-export-components
export function useExperimentalFeatures(): VisualFeatures {
  return useContext(ExperimentalFeaturesContext)
}

/**
 * 设置页实时预览动效与海洋样式，卸载或传入 null 时恢复已保存的设置。
 */
// eslint-disable-next-line react-refresh/only-export-components
export function useAppearancePreview(preview: Partial<AppearancePreview> | null) {
  const setPreview = useContext(AppearancePreviewContext)
  const key = preview ? JSON.stringify(preview) : ''
  useEffect(() => {
    if (!setPreview) return
    setPreview(key ? (JSON.parse(key) as Partial<AppearancePreview>) : null)
  }, [key, setPreview])
  useEffect(() => {
    if (!setPreview) return
    return () => setPreview(null)
  }, [setPreview])
}
