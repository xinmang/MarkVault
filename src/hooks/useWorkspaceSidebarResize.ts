import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
} from 'react'
import { useWorkspaceLayoutStore, type WorkspacePosition } from '@/stores/workspaceLayoutStore'
import {
  draggedWorkspaceSidebarWidth,
  resolveWorkspaceSidebarWidth,
  workspaceSidebarMaxWidth,
  WORKSPACE_SIDEBAR_DEFAULT_WIDTH,
  WORKSPACE_SIDEBAR_MIN_WIDTH,
} from '@/lib/workspace-sidebar'

interface ResizeSession {
  pointerId: number
  startX: number
  startWidth: number
  width: number
  side: 'left' | 'right'
  handle: HTMLDivElement
}

/** 拖动按帧更新，松手时才保存；取消、失焦和页面切换都会释放拖动状态。 */
export function useWorkspaceSidebarResize(position: WorkspacePosition) {
  const savedWidth = useWorkspaceLayoutStore((state) => state.sidebarWidth)
  const saveWidth = useWorkspaceLayoutStore((state) => state.setSidebarWidth)
  const [viewportWidth, setViewportWidth] = useState(() =>
    typeof window === 'undefined' ? 1440 : window.innerWidth
  )
  const [draftWidth, setDraftWidth] = useState<number | null>(null)
  const session = useRef<ResizeSession | null>(null)
  const frame = useRef<number | null>(null)
  const maxWidth = workspaceSidebarMaxWidth(viewportWidth)
  const width = Math.min(draftWidth ?? savedWidth, maxWidth)

  const finish = useCallback(
    (commit: boolean) => {
      const current = session.current
      if (!current) return
      session.current = null
      if (frame.current !== null) cancelAnimationFrame(frame.current)
      frame.current = null
      document.documentElement.removeAttribute('data-workspace-resizing')
      if (current.handle.hasPointerCapture(current.pointerId))
        current.handle.releasePointerCapture(current.pointerId)
      if (commit) saveWidth(current.width)
      setDraftWidth(null)
    },
    [saveWidth]
  )

  useEffect(() => {
    const resize = () => {
      finish(false)
      setViewportWidth(window.innerWidth)
    }
    const cancel = () => finish(false)
    window.addEventListener('resize', resize)
    window.addEventListener('blur', cancel)
    return () => {
      window.removeEventListener('resize', resize)
      window.removeEventListener('blur', cancel)
    }
  }, [finish])

  useEffect(() => () => finish(false), [position, finish])

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (position === 'top' || event.button !== 0 || !event.isPrimary || session.current) return
    event.preventDefault()
    event.currentTarget.focus({ preventScroll: true })
    event.currentTarget.setPointerCapture(event.pointerId)
    session.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startWidth: width,
      width,
      side: position,
      handle: event.currentTarget,
    }
    document.documentElement.setAttribute('data-workspace-resizing', '')
    setDraftWidth(width)
  }

  const updatePointer = (event: PointerEvent<HTMLDivElement>) => {
    const current = session.current
    if (!current || event.pointerId !== current.pointerId) return
    current.width = draggedWorkspaceSidebarWidth(
      current.side,
      current.startWidth,
      current.startX,
      event.clientX,
      window.innerWidth
    )
    if (frame.current !== null) return
    frame.current = requestAnimationFrame(() => {
      frame.current = null
      if (session.current) setDraftWidth(session.current.width)
    })
  }

  const reset = () => {
    finish(false)
    saveWidth(WORKSPACE_SIDEBAR_DEFAULT_WIDTH)
  }

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault()
      finish(false)
      return
    }
    if (position === 'top' || session.current) return
    const step = event.shiftKey ? 32 : 8
    let next: number
    switch (event.key) {
      case 'ArrowLeft':
        next = width + (position === 'left' ? -step : step)
        break
      case 'ArrowRight':
        next = width + (position === 'left' ? step : -step)
        break
      case 'Home':
        next = WORKSPACE_SIDEBAR_MIN_WIDTH
        break
      case 'End':
        next = maxWidth
        break
      case 'Enter':
        next = WORKSPACE_SIDEBAR_DEFAULT_WIDTH
        break
      default:
        return
    }
    event.preventDefault()
    saveWidth(Math.min(resolveWorkspaceSidebarWidth(next), maxWidth))
  }

  return {
    width,
    maxWidth,
    resizing: draftWidth !== null,
    separatorProps: {
      onPointerDown,
      onPointerMove: updatePointer,
      onPointerUp: (event: PointerEvent<HTMLDivElement>) => {
        if (event.pointerId !== session.current?.pointerId) return
        updatePointer(event)
        finish(true)
      },
      onPointerCancel: (event: PointerEvent<HTMLDivElement>) => {
        if (event.pointerId === session.current?.pointerId) finish(false)
      },
      onLostPointerCapture: (event: PointerEvent<HTMLDivElement>) => {
        if (event.pointerId === session.current?.pointerId) finish(false)
      },
      onKeyDown,
      onDoubleClick: reset,
    },
  }
}
