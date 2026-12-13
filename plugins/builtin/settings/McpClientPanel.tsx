import { MCPConnections } from '@/plugins/MCPConnections'
import { PluginAdvancedSettings } from '@/plugins/PluginAdvancedSettings'
import type { BuiltinPanelProps } from './types'

/** 外部 MCP：连接管理，以及凭据和对外工具授权。 */
export function McpClientPanel({ plugin }: Pick<BuiltinPanelProps, 'plugin'>) {
  return (
    <div className="space-y-5">
      <MCPConnections />
      <PluginAdvancedSettings plugin={plugin} />
    </div>
  )
}
