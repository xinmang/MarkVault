import type { Bookmark } from '@/lib/types'
import { googleFaviconUrl } from '@/lib/image-failures'

/**
 * 生成 Google Favicon URL 作为回退。域名查不到图标时返回空字符串
 */
export const getFaviconUrl = (url: string): string => googleFaviconUrl(url, 64)

/** 书签是否有可查看的快照 */
export function hasBookmarkSnapshot(bookmark: Pick<Bookmark, 'has_snapshot' | 'snapshot_count'>): boolean {
  return !!bookmark.has_snapshot && (bookmark.snapshot_count ?? 0) > 0
}
