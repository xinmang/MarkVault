import { useState, useMemo, useEffect, useCallback } from 'react'
import type { Bookmark } from '@/lib/types'
import {
  googleFaviconUrl as buildGoogleFaviconUrl,
  hasImageFailed,
  isGoogleDefaultIcon,
  markImageFailed,
  rememberFaviconMiss,
} from '@/lib/image-failures'

/**
 * 书签图标三级回退：cover_image → favicon → Google Favicon → 默认图标
 *
 * 加载失败的地址会记到 image-failures 里：同一张图在别处（列表图标、预览、悬停卡片）
 * 不再重复请求，Google 查不到图标的域名在一段时间内也不再查询。
 */
export function useFaviconFallback(bookmark: Bookmark) {
  const [coverImageError, setCoverImageErrorState] = useState(false)
  const [faviconError, setFaviconErrorState] = useState(false)
  const [googleFaviconIsDefault, setGoogleFaviconIsDefault] = useState(false)

  // 签名 URL 刷新后地址会变，旧的失败状态必须重置，否则图片会一直被隐藏
  useEffect(() => {
    setCoverImageErrorState(false)
  }, [bookmark.cover_image])

  useEffect(() => {
    setFaviconErrorState(false)
    setGoogleFaviconIsDefault(false)
  }, [bookmark.favicon, bookmark.url])

  const domain = useMemo(() => {
    try {
      return new URL(bookmark.url).hostname
    } catch {
      return bookmark.url.replace(/^https?:\/\//i, '').split('/')[0] || bookmark.url
    }
  }, [bookmark.url])

  // 依赖里带上失败状态：确认查不到之后重新计算，得到空地址
  const googleFaviconUrl = useMemo(
    () => (faviconError || googleFaviconIsDefault ? '' : buildGoogleFaviconUrl(bookmark.url, 64)),
    [bookmark.url, faviconError, googleFaviconIsDefault]
  )

  const coverImage = bookmark.cover_image?.trim()
  const favicon = bookmark.favicon?.trim()
  const hasCoverImage = !!coverImage && !coverImageError && !hasImageFailed(coverImage)
  const hasFavicon = !hasCoverImage && !!favicon && !faviconError && !hasImageFailed(favicon)
  const hasGoogleFavicon = !hasCoverImage && !hasFavicon && !!googleFaviconUrl
  const hasAnyIcon = hasCoverImage || hasFavicon || hasGoogleFavicon

  const setCoverImageError = useCallback(
    (failed: boolean) => {
      if (failed) markImageFailed(bookmark.cover_image)
      setCoverImageErrorState(failed)
    },
    [bookmark.cover_image]
  )

  // 自带图标和 Google 图标共用这个失败状态：失败的是当前正在显示的那一个
  const setFaviconError = useCallback(
    (failed: boolean) => {
      if (failed) markImageFailed(hasFavicon ? bookmark.favicon : googleFaviconUrl)
      setFaviconErrorState(failed)
    },
    [bookmark.favicon, googleFaviconUrl, hasFavicon]
  )

  const checkIfGoogleDefaultIcon = useCallback(
    (img: HTMLImageElement) => {
      if (isGoogleDefaultIcon(img)) {
        rememberFaviconMiss(bookmark.url)
        setGoogleFaviconIsDefault(true)
      }
    },
    [bookmark.url]
  )

  return {
    domain,
    googleFaviconUrl,
    hasCoverImage,
    hasFavicon,
    hasGoogleFavicon,
    hasAnyIcon,
    setCoverImageError,
    setFaviconError,
    checkIfGoogleDefaultIcon,
  }
}
