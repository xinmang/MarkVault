import { createContext, useContext } from 'react'

export const WorkspaceLayoutContext = createContext<{
  sidebar: boolean
  toolbarTarget: HTMLDivElement | null
}>({ sidebar: false, toolbarTarget: null })

export const useWorkspaceLayout = () => useContext(WorkspaceLayoutContext)
