import { Check, Palette, SlidersHorizontal } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { SettingsSection } from '../SettingsSection'
import { ThemePreview } from '../../../../plugins/builtin/settings/ThemePreview'
import { INTERFACE_THEMES } from '@/plugins/builtins'
import type { InterfaceTheme } from '@/plugins/interface-themes'
import { resolvePluginIcon } from '@/plugins/icons'
import { usePlugins } from '@/plugins/context'
import { PluginSettingsForm } from '@/plugins/PluginSettingsForm'
import { isPluginRunning } from '@/plugins/navigation'
import { pluginDisplayName } from '@/plugins/localize'

export type { InterfaceTheme } from '@/plugins/interface-themes'

interface ThemeSettingsTabProps {
  interfaceTheme: InterfaceTheme
  onInterfaceThemeChange: (theme: InterfaceTheme) => void
}

const THEME_OPTIONS = [
  { id: 'default' as const, icon: SlidersHorizontal },
  ...INTERFACE_THEMES.map(({ id, icon }) => ({ id, icon: resolvePluginIcon(icon) })),
]

/** 配置面板跟随已生效的主题，切换选择器的未保存草稿不会替换当前面板。 */
export function ActiveThemeSettings() {
  const { directory, safe } = usePlugins()
  const { t, i18n } = useTranslation('plugins')
  if (!directory || safe) return null
  return INTERFACE_THEMES.map(({ id, icon, settingsTitle }) => {
    const plugin = directory.plugins.find(
      (item) => item.origin === 'builtin' && item.manifest.id === 'markvault.' + id
    )
    if (!plugin?.manifest.settings || !isPluginRunning(plugin)) return null
    return (
      <SettingsSection
        key={id}
        icon={resolvePluginIcon(icon)}
        title={settingsTitle ? t(settingsTitle) : pluginDisplayName(plugin, i18n.language)}
      >
        <PluginSettingsForm plugin={plugin} />
      </SettingsSection>
    )
  })
}

export function ThemeSettingsTab({
  interfaceTheme,
  onInterfaceThemeChange,
}: ThemeSettingsTabProps) {
  const { t } = useTranslation('settings')

  return (
    <div className="space-y-6">
      <SettingsSection icon={Palette} title={t('themeSettings.title')}>
        <fieldset className="space-y-3">
          <legend className="sr-only">{t('themeSettings.label')}</legend>
          <div className="interface-theme-grid">
            {THEME_OPTIONS.map(({ id, icon: Icon }) => {
              const selected = interfaceTheme === id

              return (
                <label
                  key={id}
                  className={`interface-theme-card ${selected ? 'interface-theme-card--selected' : ''}`}
                >
                  <input
                    type="radio"
                    name="interface-theme"
                    value={id}
                    checked={selected}
                    onChange={() => onInterfaceThemeChange(id)}
                    className="sr-only"
                  />
                  <span className="interface-theme-card__body">
                    <span className="interface-theme-card__heading">
                      <span className="interface-theme-card__title-wrap">
                        <Icon className="h-4 w-4" aria-hidden="true" />
                        <span className="interface-theme-card__title">
                          {t(`themeSettings.options.${id}.title`)}
                        </span>
                      </span>
                      {selected && (
                        <span className="interface-theme-card__selected">
                          <Check className="h-3.5 w-3.5" aria-hidden="true" />
                          {t('themeSettings.selected')}
                        </span>
                      )}
                    </span>
                    <span className="interface-theme-card__description">
                      {t(`themeSettings.options.${id}.description`)}
                    </span>
                    <span className="interface-theme-card__preview">
                      <ThemePreview theme={id} />
                    </span>
                  </span>
                </label>
              )
            })}
          </div>
        </fieldset>
      </SettingsSection>
    </div>
  )
}
