import { create } from 'zustand'
import { createJSONStorage, persist } from 'zustand/middleware'
import {
  resolveWorkspaceSidebarWidth,
  WORKSPACE_SIDEBAR_DEFAULT_WIDTH,
} from '@/lib/workspace-sidebar'

export const WORKSPACE_POSITIONS = ['top', 'left', 'right'] as const
export type WorkspacePosition = (typeof WORKSPACE_POSITIONS)[number]

export function resolveWorkspacePosition(value: unknown): WorkspacePosition {
  return value === 'left' || value === 'right' ? value : 'top'
}

interface WorkspaceLayoutState {
  position: WorkspacePosition
  sidebarWidth: number
  setPosition: (position: WorkspacePosition) => void
  setSidebarWidth: (width: number) => void
}

/** 所有管理页面共用一个位置；本地存储不可用时仍能在当前会话切换。 */
export const useWorkspaceLayoutStore = create<WorkspaceLayoutState>()(
  persist(
    (set) => ({
      position: 'top',
      sidebarWidth: WORKSPACE_SIDEBAR_DEFAULT_WIDTH,
      setPosition: (position) => set({ position: resolveWorkspacePosition(position) }),
      setSidebarWidth: (width) => set({ sidebarWidth: resolveWorkspaceSidebarWidth(width) }),
    }),
    {
      name: 'markvault:workspace-layout',
      storage: createJSONStorage(() => ({
        getItem: (name) => {
          try {
            return localStorage.getItem(name)
          } catch {
            return null
          }
        },
        setItem: (name, value) => {
          try {
            localStorage.setItem(name, value)
          } catch {
            /* 只保留会话偏好 */
          }
        },
        removeItem: (name) => {
          try {
            localStorage.removeItem(name)
          } catch {
            /* 存储被禁用 */
          }
        },
      })),
      partialize: ({ position, sidebarWidth }) => ({ position, sidebarWidth }),
      merge: (saved, current) => ({
        ...current,
        position: resolveWorkspacePosition(
          (saved as Partial<WorkspaceLayoutState> | null)?.position
        ),
        sidebarWidth: resolveWorkspaceSidebarWidth(
          (saved as Partial<WorkspaceLayoutState> | null)?.sidebarWidth
        ),
      }),
    }
  )
)
