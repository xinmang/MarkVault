import { lazy, useState } from 'react'
import { useExperimentalFeatures } from '@/contexts/ExperimentalFeaturesContext'
import { resolveOceanBackground } from '@/lib/ocean-background'
import { useBuiltinPlugin, usePlugins } from '@/plugins/context'
import { VisualBoundary } from '@/plugins/VisualBoundary'
import { useThemeStore } from '@/stores/themeStore'

const OceanBackground = lazy(async () => ({
  default: (await import('../ocean/OceanBackground')).OceanBackground,
}))

/** 公开页没有账号偏好时沿用本机选择。画布不可用时也要撤销页面的透明底色。 */
export function useBuiltinBackground(suspended: boolean) {
  const { loading } = usePlugins()
  const enabled = useBuiltinPlugin('ocean')
  const { oceanBackground } = useExperimentalFeatures()
  const browserOcean = useThemeStore((state) => state.oceanBackground)
  const mode = oceanBackground ?? resolveOceanBackground(browserOcean)
  const [ready, setReady] = useState(false)
  if (suspended || loading || !enabled || mode === 'off') return { className: '', layer: null }

  return {
    className: ready ? 'themed-root--ocean' : '',
    layer: (
      <VisualBoundary id="ocean" key={mode}>
        <OceanBackground mode={mode} onReadyChange={setReady} />
      </VisualBoundary>
    ),
  }
}
