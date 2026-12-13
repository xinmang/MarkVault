import registry from '../../plugins/builtins.json'
import { PLUGIN_CATEGORIES, type PluginCategory } from '@shared/plugin-types'

/** 和 Go 共用编译期登记表，未加载账号目录时也能解析设置深链接。 */
export type BuiltinSection = keyof typeof registry
export type BuiltinId = {
  [Section in BuiltinSection]: keyof (typeof registry)[Section]
}[BuiltinSection]

interface BuiltinEntry {
  id: BuiltinId
  section: BuiltinSection
  order: number
  category: PluginCategory
  name: string
  kind: string
  icon: string
  preference?: string
  page?: string
  picker?: boolean
  desktopOnly?: boolean
  selfManaged?: boolean
  exclusive?: string
  fallback?: boolean
  settingsTitle?: string
}

const byId = new Map<string, BuiltinEntry>()
for (const section of Object.keys(registry) as BuiltinSection[]) {
  for (const [short, entry] of Object.entries(registry[section])) {
    const id = 'markvault.' + short
    const category = PLUGIN_CATEGORIES.find((value) => value === entry.category)
    if (!category || byId.has(id)) throw new Error(`内置插件分类无效或重复登记 ${id}`)
    byId.set(id, { ...entry, id: short as BuiltinId, section, category, order: byId.size })
  }
}

export const BUILTINS: readonly BuiltinEntry[] = [...byId.values()]
export const getBuiltin = (id: string) => byId.get(id)

/** 保留清单键名的字面量联合类型，组件映射缺项时由 TypeScript 报错。 */
export type ModePrefix = 'view' | 'tag' | 'tab' | 'home' | 'tabs'
export type LayoutId = keyof typeof registry.layouts
type ModeName<Key, Prefix extends string> = Key extends `${Prefix}-${infer Name}` ? Name : never
type Names<Prefix extends ModePrefix> = ModeName<
  Prefix extends 'home' | 'tabs' ? keyof typeof registry.theme : keyof typeof registry.layouts,
  Prefix
>
export function builtinModes<Prefix extends ModePrefix>(prefix: Prefix): readonly Names<Prefix>[] {
  const section = prefix === 'home' || prefix === 'tabs' ? 'theme' : 'layouts'
  return BUILTINS.filter(
    (item) => item.section === section && item.id.startsWith(prefix + '-')
  ).map((item) => item.id.slice(prefix.length + 1) as Names<Prefix>)
}

type ThemeEntries = typeof registry.theme
export type InterfaceThemeId = {
  [Id in keyof ThemeEntries]: ThemeEntries[Id] extends { exclusive: string } ? Id : never
}[keyof ThemeEntries]
function isThemeEntry(item: BuiltinEntry): item is BuiltinEntry & { id: InterfaceThemeId } {
  return item.section === 'theme' && item.exclusive === 'interface-theme'
}
export const INTERFACE_THEMES = BUILTINS.filter(isThemeEntry)

export function isInterfaceTheme(id: string) {
  const entry = getBuiltin(id)
  return entry !== undefined && isThemeEntry(entry)
}

export const hasBuiltinSection = (section: string): section is BuiltinSection =>
  Object.prototype.hasOwnProperty.call(registry, section)
