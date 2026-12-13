import type { PluginState } from '@shared/plugin-types'
import type { UserPreferences } from '@/lib/types'
import type { AppearancePreview } from '@/contexts/ExperimentalFeaturesContext'

/** 使用全局保存栏的面板通过 onChange 更新设置页草稿。 */
export interface SettingsDraft {
  preferences: UserPreferences
  appearance: AppearancePreview | null
  onChange: (updates: Partial<UserPreferences>) => void
}

export interface BuiltinPanelProps extends SettingsDraft {
  plugin: PluginState
}
