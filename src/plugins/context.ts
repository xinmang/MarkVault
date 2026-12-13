import { createContext, useCallback, useContext } from 'react'
import type { PluginDirectory } from '@shared/plugin-types'
import { isPluginRunning } from './navigation'

export const PluginContext = createContext<{
  directory?: PluginDirectory
  safe: boolean
  ready: boolean
  /** 当前账号首次请求目录中，不包括后台刷新、读取失败和公开页。 */
  loading?: boolean
  refresh: () => Promise<unknown>
}>({ safe: false, ready: false, refresh: async () => undefined })
export const usePlugins = () => useContext(PluginContext)

/** 功能入口必须等待目录就绪并确认运行状态，不能沿用视觉插件的加载兜底。 */
export function useBuiltinPluginRunning(id: string): boolean {
  const { directory, safe, ready } = usePlugins()
  return (
    !safe &&
    ready &&
    isPluginRunning(directory?.plugins.find((item) => item.manifest.id === 'markvault.' + id))
  )
}

/** 一次读取目录，按需查询视觉功能。未加载账号目录时保持既有视觉效果。 */
export function useBuiltinAvailability() {
  const { directory, safe, ready } = usePlugins()
  return useCallback(
    (id: string) => {
      if (safe) return false
      if (!ready || !directory) return true
      const item = directory.plugins.find((item) => item.manifest.id === 'markvault.' + id)
      return Boolean(item && (item.preferenceBound ? !item.disabled : item.status === 'running'))
    },
    [directory, ready, safe]
  )
}

export function useBuiltinPlugin(id: string): boolean {
  const available = useBuiltinAvailability()
  return available(id)
}
