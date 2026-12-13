import {
  lazy,
  useContext,
  type ComponentType,
  type LazyExoticComponent,
  type ReactNode,
} from 'react'
import { useTranslation } from 'react-i18next'
import { PublicShareSlugContext } from '@/contexts/PublicShareSlugContext'
import { logger } from '@/lib/logger'
import { useToastStore } from '@/stores/toastStore'
import { BOOKMARK_LAYOUT_LOADERS, TAG_LAYOUT_LOADERS } from '../../plugins/builtin/layouts/registry'
import { TAB_LAYOUT_LOADERS } from '../../plugins/builtin/layouts/tab-registry'
import { HOME_SHELL_LOADERS, TAB_SHELL_LOADERS } from '../../plugins/builtin/shells/registry'
import { BuiltinBoundary, BuiltinLoading } from './BuiltinBoundary'
import type { ModePrefix } from './builtins'
import { usePlugins } from './context'
import { isPluginRunning } from './navigation'
import { pluginDisplayName } from './localize'

export type BuiltinViewLoader<Props> = () => Promise<ComponentType<Props>>

type LazyView<Props> = LazyExoticComponent<ComponentType<Props>>

interface SlotProps<Name, Props> {
  name?: Name
  children: (View?: LazyView<Props>) => ReactNode
}

function createSlot<Name extends string, Props>(
  prefix: ModePrefix,
  loaders: Record<Name, BuiltinViewLoader<Props>>
) {
  // 在模块装配时固定组件身份；lazy 只在实际挂载时才执行 import，切换回来可复用。
  const views = new Map<Name, LazyView<Props>>()
  for (const name in loaders) {
    const load = loaders[name]
    const View = lazy(async () => ({ default: await load() }))
    views.set(name, View)
  }

  return function BuiltinView({ name, children }: SlotProps<Name, Props>) {
    const { t, i18n } = useTranslation('plugins')
    const { directory, ready, safe, loading } = usePlugins()
    // 分享页只复用随应用编译的首页骨架，不读取账号目录或加载其他插件。
    const shareSlug = useContext(PublicShareSlugContext)
    const publicShell = Boolean(shareSlug) && prefix === 'home'
    const View = name && views.get(name)
    if (!View || safe) return children()
    // 旧缓存可能来自其他账号或已停用的插件，不能用它决定是否下载模块。
    if (!publicShell && loading) return <BuiltinLoading />

    const id = `markvault.${prefix}-${name}`
    const plugin = directory?.plugins.find((item) => item.manifest.id === id)
    if (!publicShell && (!ready || plugin?.origin !== 'builtin' || !isPluginRunning(plugin)))
      return children()

    const report = (error: Error) => {
      logger.error('内置视图不可用', id, error)
      const title = plugin
        ? pluginDisplayName(plugin, i18n.language)
        : t(`shells.home.${name}.name`)
      useToastStore.getState().warning(t('viewFallback', { name: title }))
    }
    // 切换视图时重置错误；等待期间不要挂载默认骨架，避免它又加载选中的子布局。
    return (
      <BuiltinBoundary key={name} fallback={() => children()} onError={report}>
        {children(View)}
      </BuiltinBoundary>
    )
  }
}

export const BookmarkLayoutSlot = createSlot('view', BOOKMARK_LAYOUT_LOADERS)
export const TagLayoutSlot = createSlot('tag', TAG_LAYOUT_LOADERS)
export const TabLayoutSlot = createSlot('tab', TAB_LAYOUT_LOADERS)
export const HomeShellSlot = createSlot('home', HOME_SHELL_LOADERS)
export const TabShellSlot = createSlot('tabs', TAB_SHELL_LOADERS)
