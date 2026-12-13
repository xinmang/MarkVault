import { lazy, type ComponentType, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { RelatedPlugins } from '@/components/settings/RelatedPlugins'
import { usePlugins } from '@/plugins/context'
import { getBuiltin, type BuiltinId, type BuiltinSection } from '@/plugins/builtins'
import type { InterfaceTheme } from '@/plugins/interface-themes'
import type { BuiltinPanelProps, SettingsDraft } from './types'

function panel(load: () => Promise<ComponentType<BuiltinPanelProps>>) {
  return lazy(async () => ({ default: await load() }))
}

/** 保持组件身份稳定，只有展开的条目才会触发对应的动态导入。 */
const panels: Partial<Record<BuiltinId, ComponentType<BuiltinPanelProps>>> = {
  palettes: panel(
    async () => (await import('@/components/settings/PalettePluginSettings')).PalettePluginSettings
  ),
  'theme-transition': panel(
    async () =>
      (await import('@/components/settings/ThemeTransitionSettings')).ThemeTransitionSettings
  ),
  ocean: panel(async () => (await import('./OceanPanel')).OceanPanel),
  motion: panel(async () => (await import('./MotionPluginSettings')).MotionPluginSettings),
  'tag-heat': panel(async () => (await import('./TagHeatPanel')).TagHeatPanel),
  'url-privacy': panel(async () => (await import('./UrlPrivacyPanel')).UrlPrivacyPanel),
  'hover-card': panel(async () => (await import('./HoverCardPanel')).HoverCardPanel),
  models: panel(async () => (await import('./ModelProviderPanel')).ModelProviderPanel),
  'mcp-client': panel(async () => (await import('./McpClientPanel')).McpClientPanel),
  'image-hosting': panel(async () => (await import('./ImageHostingPanel')).ImageHostingPanel),
  'browser-extension': panel(
    async () =>
      (await import('@/pages/extension/BrowserExtensionDownload')).BrowserExtensionDownload
  ),
  passkey: panel(async () => (await import('../passkey/PasskeySettings')).PasskeySettings),
}

interface BuiltinSettingsProps extends SettingsDraft {
  section: BuiltinSection
  savedTheme: InterfaceTheme
  disabled: boolean
  onBusyChange: (busy: boolean) => void
}

export function BuiltinSettings({
  section,
  savedTheme,
  disabled,
  onBusyChange,
  ...draft
}: BuiltinSettingsProps) {
  const { t } = useTranslation('plugins')
  const { directory } = usePlugins()
  const settings: Record<string, ReactNode> = {}
  for (const plugin of directory?.plugins ?? []) {
    if (plugin.origin !== 'builtin') continue
    const item = getBuiltin(plugin.manifest.id)
    if (item?.section !== section || item.picker) continue
    const Panel = panels[item.id]
    if (Panel) settings[plugin.manifest.id] = <Panel plugin={plugin} {...draft} />
  }
  return (
    <RelatedPlugins
      section={section}
      settings={settings}
      disabled={disabled}
      onBusyChange={onBusyChange}
      notes={{
        'markvault.cursor': savedTheme === 'vibehub' ? undefined : t('featureNote.cursor'),
        'markvault.ocean': savedTheme === 'ascii' ? t('featureNote.oceanAscii') : undefined,
      }}
    />
  )
}
