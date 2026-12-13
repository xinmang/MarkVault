import { BUILTINS, getBuiltin } from './builtins'
import { PLUGIN_CATEGORIES, type PluginCategory, type PluginState } from '@shared/plugin-types'

/** 设置页与自定义插件页共用同一份功能归属，避免分类与链接漂移。 */
export { PLUGIN_CATEGORIES }
export type { PluginCategory }

/** 只向导航调用者提供分区、跳转地址和选择器类型。 */
export function getBuiltinNavigation(id: string) {
  const entry = getBuiltin(id)
  if (!entry) return undefined
  const { category, section, page, picker } = entry
  return { category, section, ...(page && { page }), ...(picker && { picker }) }
}

/** 设置页按清单登记顺序排列，未登记的排在最后。 */
export function builtinOrder(id: string): number {
  return getBuiltin(id)?.order ?? BUILTINS.length
}

/** 内置功能在设置页的地址：定位到所属分区，有独立条目的功能同时展开它的设置。 */
export function featureSettingsPath(id: string, safe = false): string {
  const navigation = getBuiltinNavigation(id)
  const params = new URLSearchParams()
  if (navigation) params.set('section', navigation.section)
  if (navigation && !navigation.picker) params.set('plugin', id)
  if (safe) params.set('safe', '1')
  const query = params.toString()
  return '/settings/general' + (query ? '?' + query : '')
}

export function getPluginCategory(plugin: PluginState): PluginCategory {
  const declared = plugin.manifest.category
  if (declared && PLUGIN_CATEGORIES.includes(declared)) return declared
  const builtin = plugin.origin === 'builtin' ? getBuiltinNavigation(plugin.manifest.id) : undefined
  if (builtin) return builtin.category
  const kinds = plugin.manifest.contributes.map((item) => item.kind)
  if (kinds.includes('theme')) return 'appearance'
  if (kinds.includes('motion') || kinds.includes('background')) return 'effects'
  if (kinds.includes('agent') || kinds.includes('provider') || kinds.includes('tool'))
    return 'intelligence'
  if (kinds.includes('mcp')) return 'connections'
  if (plugin.manifest.contributes.some((item) => item.slot === 'statistics')) return 'insights'
  return 'other'
}

export function isPluginRunning(plugin?: PluginState): boolean {
  return Boolean(plugin && plugin.enabled && !plugin.disabled && plugin.status === 'running')
}
