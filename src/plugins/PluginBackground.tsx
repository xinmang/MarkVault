import { useCallback, useState } from 'react'
import { useLocation } from 'react-router-dom'
import type { PluginState } from '@shared/plugin-types'
import { useExperimentalFeatures } from '@/contexts/ExperimentalFeaturesContext'
import { useBuiltinBackground } from '../../plugins/builtin/visuals/background'
import { usePlugins } from './context'
import { isPluginRunning } from './navigation'
import { SandboxPanel } from './SandboxPanel'
import './background.css'

/** 第三方背景只选一个。保留原先通过 background 插槽接入的页面和面板。 */
function selectedBackground(plugins: PluginState[]) {
  for (const plugin of plugins) {
    if (plugin.origin === 'builtin' || !isPluginRunning(plugin)) continue
    const entry = plugin.manifest.contributes.find(
      (c) =>
        c.entry &&
        (c.kind === 'background' ||
          (c.slot === 'background' && ['page', 'panel', 'action'].includes(c.kind)))
    )
    if (entry?.entry) return { plugin, entry: entry.entry, id: entry.id }
  }
}

export function usePluginBackground() {
  const { directory, safe, ready } = usePlugins()
  const { pathname } = useLocation()
  const { motion } = useExperimentalFeatures()
  const selected = ready && !safe && directory ? selectedBackground(directory.plugins) : undefined
  const path = selected && `/p/${selected.plugin.manifest.id}/${selected.id}`
  const canvas = path && pathname === path
  const key =
    selected && motion.active && !canvas ? `${path}/${selected.plugin.revision}` : undefined
  const [failed, setFailed] = useState<string>()
  const onFailure = useCallback(() => setFailed(key), [key])
  const external = selected && key && key !== failed
  const builtin = useBuiltinBackground(Boolean(external || canvas))
  if (!selected || !external) return builtin
  return {
    className: 'themed-root--plugin-background',
    layer: (
      <div className="plugin-background-shell" aria-hidden="true" ref={makeInert}>
        <SandboxPanel
          key={key}
          plugin={selected.plugin}
          entry={selected.entry}
          display="background"
          onFailure={onFailure}
        />
      </div>
    ),
  }
}

// 被动背景不能获得焦点或挡住业务操作，交互由独立运行页提供。
function makeInert(element: HTMLDivElement | null) {
  element?.setAttribute('inert', '')
}
