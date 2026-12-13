import type { BuiltinViewLoader } from '@/plugins/BuiltinView'
import type { PluginTagLayout, PluginViewMode } from '@/lib/constants/bookmarks'
import type { BookmarkLayoutViewProps } from './shared'
import type { TagLayoutProps } from './TagButton'

/** 只登记加载器，宿主选中布局后再加载对应实现。 */
export const BOOKMARK_LAYOUT_LOADERS: Record<
  PluginViewMode,
  BuiltinViewLoader<BookmarkLayoutViewProps>
> = {
  gallery: async () => (await import('../view-gallery/BookmarkGalleryView')).BookmarkGalleryView,
  timeline: async () =>
    (await import('../view-timeline/BookmarkTimelineView')).BookmarkTimelineView,
  domains: async () => (await import('../view-domains/BookmarkDomainsView')).BookmarkDomainsView,
  focus: async () => (await import('../view-focus/BookmarkFocusView')).BookmarkFocusView,
}

export const TAG_LAYOUT_LOADERS: Record<PluginTagLayout, BuiltinViewLoader<TagLayoutProps>> = {
  cloud: async () => (await import('../tag-cloud/TagCloud')).TagCloud,
  bars: async () => (await import('../tag-bars/TagBars')).TagBars,
}
