import { usePlugins } from '@/plugins/context'
import { PluginModelSelector } from '@/plugins/PluginModelSelector'
import { AiSettingsTab } from '@/components/settings/tabs/AiSettingsTab'
import type { BuiltinPanelProps } from './types'

/** 模型供应商：AI 服务配置；装有第三方模型供应商时，另外提供选择当前供应商的下拉框。 */
export function ModelProviderPanel({ plugin }: Pick<BuiltinPanelProps, 'plugin'>) {
  const { directory } = usePlugins()
  const thirdParty = directory?.plugins.some(
    (item) =>
      item.origin !== 'builtin' &&
      item.status === 'running' &&
      item.manifest.contributes.some((contribution) => contribution.kind === 'provider')
  )
  return (
    <div className="space-y-5">
      {(thirdParty || Boolean(plugin.config.providerId)) && <PluginModelSelector plugin={plugin} />}
      <AiSettingsTab />
    </div>
  )
}
