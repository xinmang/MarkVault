import { useTranslation } from 'react-i18next'
import { RotateCcw, SwatchBook } from 'lucide-react'
import { useThemeStore } from '@/stores/themeStore'
import { COLOR_THEME_OPTIONS } from '@/lib/color-themes'

/** 配色属于浏览器本地偏好，与明暗切换分别保存。 */
export function PalettePluginSettings() {
  const { t } = useTranslation('plugins')
  const {
    colorTheme,
    customColor,
    iconBgColor,
    relatedTagColor,
    setColorTheme,
    setCustomColor,
    setIconBgColor,
    setRelatedTagColor,
  } = useThemeStore()
  const activeSwatch =
    colorTheme === 'custom'
      ? customColor
      : (COLOR_THEME_OPTIONS.find((option) => option.id === colorTheme)?.swatch ?? customColor)
  const pickerIconBg = iconBgColor ?? activeSwatch
  const pickerRelatedTag = relatedTagColor ?? activeSwatch

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">{t('paletteSettingsHint')}</p>
      <div
        className="flex flex-wrap gap-2"
        role="group"
        aria-label={t('common:nav.colorThemeLabel')}
      >
        {COLOR_THEME_OPTIONS.map((option) => (
          <button
            key={option.id}
            type="button"
            className="motion-option inline-flex items-center gap-2 min-h-9 rounded-lg border px-3 text-sm"
            aria-pressed={colorTheme === option.id}
            onClick={() => setColorTheme(option.id)}
          >
            <span
              className="h-3 w-3 rounded-full"
              style={{ backgroundColor: option.id === 'custom' ? customColor : option.swatch }}
              aria-hidden="true"
            />
            {t('common:nav.colorThemes.' + option.id)}
          </button>
        ))}
        <label className="inline-flex min-h-9 items-center gap-2 rounded-lg border px-3 text-sm">
          <span>{t('customPaletteColor')}</span>
          <input
            type="color"
            className="h-7 w-9 cursor-pointer rounded border-0 bg-transparent p-0"
            value={customColor}
            aria-label={t('customPaletteColor')}
            onChange={(event) => {
              setCustomColor(event.target.value)
              setColorTheme('custom')
            }}
          />
        </label>
      </div>

      {/* 图标背景色：默认跟随当前配色方案，也可以单独自定义 */}
      <div className="flex flex-wrap items-center gap-2.5 pt-2 border-t border-border">
        <span className="settings-plugin-icon" aria-hidden="true">
          <SwatchBook size={16} className="text-primary" />
        </span>
        <label className="inline-flex min-h-9 items-center gap-2 rounded-lg border px-3 text-sm">
          <span>{t('paletteIconBgColor')}</span>
          <input
            type="color"
            className="h-7 w-9 cursor-pointer rounded border-0 bg-transparent p-0"
            value={pickerIconBg}
            aria-label={t('paletteIconBgColor')}
            onChange={(event) => setIconBgColor(event.target.value)}
          />
        </label>
        {iconBgColor ? (
          <button
            type="button"
            className="motion-option inline-flex items-center gap-1.5 min-h-9 rounded-lg border px-3 text-xs text-muted-foreground hover:text-foreground"
            onClick={() => setIconBgColor(null)}
          >
            <RotateCcw size={13} aria-hidden="true" />
            {t('paletteIconBgReset')}
          </button>
        ) : (
          <span className="text-xs text-muted-foreground">{t('paletteIconBgAuto')}</span>
        )}
      </div>
      {/* 待选标签（虚线框关联标签）文字与边框颜色：默认跟随当前配色方案，也可单独自定义 */}
      <div className="flex flex-wrap items-center gap-2.5 pt-2 border-t border-border">
        <span
          className="tag-item inline-flex items-center px-2.5 py-1 rounded-full border border-dashed text-xs font-medium"
          data-state="related"
          style={
            relatedTagColor
              ? undefined
              : {
                  color: 'var(--lg-selection-edge, var(--primary))',
                  borderColor: 'color-mix(in srgb, var(--lg-selection-edge, var(--primary)) 55%, transparent)',
                }
          }
          aria-hidden="true"
        >
          {t('paletteRelatedTagPreview')}
        </span>
        <label className="inline-flex min-h-9 items-center gap-2 rounded-lg border px-3 text-sm">
          <span>{t('paletteRelatedTagColor')}</span>
          <input
            type="color"
            className="h-7 w-9 cursor-pointer rounded border-0 bg-transparent p-0"
            value={pickerRelatedTag}
            aria-label={t('paletteRelatedTagColor')}
            onChange={(event) => setRelatedTagColor(event.target.value)}
          />
        </label>
        {relatedTagColor ? (
          <button
            type="button"
            className="motion-option inline-flex items-center gap-1.5 min-h-9 rounded-lg border px-3 text-xs text-muted-foreground hover:text-foreground"
            onClick={() => setRelatedTagColor(null)}
          >
            <RotateCcw size={13} aria-hidden="true" />
            {t('paletteIconBgReset')}
          </button>
        ) : (
          <span className="text-xs text-muted-foreground">{t('paletteIconBgAuto')}</span>
        )}
      </div>
    </div>
  )
}
