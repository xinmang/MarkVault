import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Sparkles } from 'lucide-react'
import { LiquidGlassButton, LiquidGlassNavLens } from './LiquidGlass'
import { useLiquidGlassTheme } from './context'

const PREVIEW_TABS = ['optics', 'motion', 'tint'] as const

/**
 * 液态玻璃设置页顶部的实时光学预览舞台：
 * 用高对比色带与几何底纹提供可供清晰玻璃折射的背景，
 * 展示透明按钮、着色主按钮与滑动透镜分段控制器，随下方设置草稿实时响应。
 */
export function LiquidGlassPreviewStage({ hasDraft }: { hasDraft: boolean }) {
  const { t } = useTranslation('plugins')
  const glass = useLiquidGlassTheme()
  const [tab, setTab] = useState<(typeof PREVIEW_TABS)[number]>('optics')

  return (
    <div className="lg-preview-stage" data-lg-stage-bg={glass?.background ?? 'solid'}>
      <div className="lg-preview-stage__header">
        <div className="lg-preview-stage__title">
          <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{t('liquidGlass.preview.label')}</span>
          {hasDraft && <span className="lg-preview-stage__badge">{t('liquidGlass.preview.draftBadge')}</span>}
        </div>
        <p className="lg-preview-stage__hint">{t('liquidGlass.preview.hint')}</p>
      </div>

      {/* 鲜明几何色带与文字纹理作为折射舞台，严格遵守控件 40px 行高与 >= 8px 间距 */}
      <div className="lg-preview-stage__canvas">
        <span className="lg-preview-stage__watermark" aria-hidden="true">
          LIQUID GLASS · {glass?.bendMode?.toUpperCase() ?? 'BEZEL'} · {glass?.refraction ?? 100}%
        </span>

        <div className="lg-preview-stage__controls">
          <LiquidGlassButton
            material="clear"
            className="btn btn-sm min-h-10 px-4"
            onClick={() => setTab((current) => (current === 'optics' ? 'motion' : 'optics'))}
          >
            {t('liquidGlass.preview.clearButton')}
          </LiquidGlassButton>

          <LiquidGlassButton
            tone="primary"
            material="tinted"
            className="btn btn-primary btn-sm min-h-10 px-4"
            onClick={() => setTab((current) => (current === 'tint' ? 'optics' : 'tint'))}
          >
            {t('liquidGlass.preview.tintedButton')}
          </LiquidGlassButton>

          <div
            className="lg-nav-track lg-preview-stage__tabs"
            role="radiogroup"
            aria-label={t('liquidGlass.preview.tabsLabel')}
          >
            <LiquidGlassNavLens value={tab} />
            {PREVIEW_TABS.map((item) => {
              const active = tab === item
              const labelKey =
                item === 'optics'
                  ? 'liquidGlass.preview.tabOptics'
                  : item === 'motion'
                    ? 'liquidGlass.preview.tabMotion'
                    : 'liquidGlass.preview.tabTint'
              return (
                <button
                  key={item}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  data-glass-option=""
                  className="lg-preview-stage__tab"
                  onClick={() => setTab(item)}
                >
                  {active && <span data-glass-highlight="" aria-hidden="true" />}
                  <span className="relative z-10">{t(labelKey)}</span>
                </button>
              )
            })}
          </div>
        </div>
      </div>
    </div>
  )
}
