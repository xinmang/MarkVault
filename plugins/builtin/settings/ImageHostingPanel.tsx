import { ImageHostingSettings } from '@/plugins/ImageHostingSettings'
import type { BuiltinPanelProps } from './types'

/** 图床：保存后修订号变化，按新配置重新挂载表单。 */
export function ImageHostingPanel({ plugin }: Pick<BuiltinPanelProps, 'plugin'>) {
  return <ImageHostingSettings key={plugin.revision} plugin={plugin} />
}
