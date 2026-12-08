export const WORKSPACE_SIDEBAR_DEFAULT_WIDTH = 288
export const WORKSPACE_SIDEBAR_MIN_WIDTH = 240
export const WORKSPACE_SIDEBAR_MAX_WIDTH = 480
const WORKSPACE_CONTENT_MIN_WIDTH = 640

/** 缓存中的宽度只接受有限数字，旧缓存和损坏的数据使用默认值。 */
export function resolveWorkspaceSidebarWidth(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return WORKSPACE_SIDEBAR_DEFAULT_WIDTH
  return Math.round(
    Math.max(WORKSPACE_SIDEBAR_MIN_WIDTH, Math.min(WORKSPACE_SIDEBAR_MAX_WIDTH, value))
  )
}

/** 缩小窗口只收窄实际显示宽度，不覆盖用户保存的桌面宽度。 */
export function workspaceSidebarMaxWidth(viewportWidth: number): number {
  return Math.max(
    WORKSPACE_SIDEBAR_MIN_WIDTH,
    Math.min(WORKSPACE_SIDEBAR_MAX_WIDTH, viewportWidth - WORKSPACE_CONTENT_MIN_WIDTH)
  )
}

export function draggedWorkspaceSidebarWidth(
  side: 'left' | 'right',
  startWidth: number,
  startX: number,
  clientX: number,
  viewportWidth: number
): number {
  const delta = (clientX - startX) * (side === 'left' ? 1 : -1)
  return Math.min(
    resolveWorkspaceSidebarWidth(startWidth + delta),
    workspaceSidebarMaxWidth(viewportWidth)
  )
}
