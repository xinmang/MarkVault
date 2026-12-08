import type { ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useWorkspaceLayout } from '@/contexts/WorkspaceLayoutContext'

/** 保留页面自己的数据和事件，只把整排工具移到共享页头的侧边插槽。 */
export function WorkspaceToolbar({
  children,
  className = '',
}: {
  children: ReactNode
  className?: string
}) {
  const { sidebar, toolbarTarget } = useWorkspaceLayout()
  const toolbar = <div className={`workspace-toolbar ${className}`}>{children}</div>
  return sidebar && toolbarTarget ? createPortal(toolbar, toolbarTarget) : toolbar
}
