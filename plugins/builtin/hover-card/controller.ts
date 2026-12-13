import type { Bookmark } from '@/lib/types'

export interface PreviewState {
  bookmark: Bookmark
  anchor: DOMRect
  pointerX: number
  pointerY: number
}

/** 每个 Provider 独立管理一个候选或已显示的条目，空闲时不监听窗口事件。 */
export function createHoverCardController(publish: (preview: PreviewState | null) => void) {
  let delay: number | null = null
  let timer: ReturnType<typeof setTimeout> | null = null
  let active: { owner: string; bookmark: Bookmark; element: HTMLElement } | null = null

  function close() {
    if (!active) return
    active = null
    window.removeEventListener('resize', close)
    window.removeEventListener('scroll', close, true)
    if (timer !== null) {
      clearTimeout(timer)
      timer = null
    } else {
      publish(null)
    }
  }

  function disable() {
    delay = null
    close()
  }

  function show(owner: string, bookmark: Bookmark, element: HTMLElement) {
    if (delay === null || window.matchMedia?.('(hover: none)').matches) return
    if (active?.owner === owner && active.element === element) return
    close()
    active = { owner, bookmark, element }
    // 延迟期间滚动也应取消，避免在已经移走的条目旁弹出预览。
    window.addEventListener('resize', close)
    window.addEventListener('scroll', close, true)
    timer = setTimeout(() => {
      if (!element.isConnected) return close()
      timer = null
      publish({ bookmark, anchor: element.getBoundingClientRect(), pointerX: 0.5, pointerY: 0.5 })
    }, delay)
  }

  function move(owner: string, clientX: number, clientY: number) {
    if (active?.owner !== owner || timer !== null) return
    const anchor = active.element.getBoundingClientRect()
    const pointerX = Math.min(1, Math.max(0, (clientX - anchor.left) / Math.max(1, anchor.width)))
    const pointerY = Math.min(1, Math.max(0, (clientY - anchor.top) / Math.max(1, anchor.height)))
    publish({ bookmark: active.bookmark, anchor, pointerX, pointerY })
  }

  return {
    enable(delayMs: number) {
      delay = delayMs
    },
    disable,
    show,
    move,
    hide(owner: string) {
      if (active?.owner === owner) close()
    },
  }
}
