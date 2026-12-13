import type { BuiltinViewLoader } from '@/plugins/BuiltinView'
import type { TabLayout } from '@/plugins/layouts'
import type { TabLayoutProps } from './tab-shared'

/** 单独装配标签页组布局，避免书签和标签视图一起加载拖放组件。 */
export const TAB_LAYOUT_LOADERS: Record<
  Exclude<TabLayout, 'default'>,
  BuiltinViewLoader<TabLayoutProps>
> = {
  board: async () => (await import('../tab-board/TabBoard')).TabBoard,
  compact: async () => (await import('../tab-compact/TabCompactList')).TabCompactList,
}
