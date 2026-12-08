import { create } from 'zustand'
import { useAuthStore } from './authStore'
import {
  agentChatService,
  type AgentChatInputMessage,
  type PendingAgentAction,
} from '@/services/agent-chat'

export interface ConversationMessage extends AgentChatInputMessage {
  id: string
  tone?: 'normal' | 'success' | 'error'
}

interface AgentChatState {
  open: boolean
  pinned: boolean
  agentId: string
  input: string
  messages: ConversationMessage[]
  pendingActions: PendingAgentAction[]
  isSending: boolean
  isClearing: boolean
  confirmingActionId: string | null
  operationError: string | null
  generation: number
  setOpen: (open: boolean) => void
  setPinned: (pinned: boolean) => void
  setInput: (input: string) => void
  selectAgent: (agentId: string) => void
  reset: () => void
}

const initialConversation = () => ({
  agentId: 'markvault.agent',
  input: '',
  messages: [] as ConversationMessage[],
  pendingActions: [] as PendingAgentAction[],
  isSending: false,
  isClearing: false,
  confirmingActionId: null as string | null,
  operationError: null as string | null,
})

/** 对话只保存在当前登录会话的内存中，浮窗与完整页面共用，不写入浏览器存储。 */
export const useAgentChatStore = create<AgentChatState>((set, get) => ({
  ...initialConversation(),
  open: false,
  pinned: false,
  generation: 0,
  setOpen: (open) => set({ open }),
  setPinned: (pinned) => set({ pinned }),
  setInput: (input) => set({ input }),
  selectAgent: (agentId) => {
    const state = get()
    if (busy(state) || state.pendingActions.length > 0 || agentId === state.agentId) return
    set({ ...initialConversation(), agentId, generation: state.generation + 1 })
  },
  reset: () =>
    set((state) => ({
      ...initialConversation(),
      open: false,
      pinned: false,
      generation: state.generation + 1,
    })),
}))

function busy(state: AgentChatState): boolean {
  return state.isSending || state.isClearing || state.confirmingActionId !== null
}

function message(
  role: ConversationMessage['role'],
  content: string,
  tone: ConversationMessage['tone'] = 'normal'
): ConversationMessage {
  return { id: crypto.randomUUID(), role, content, tone }
}

function errorText(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback
}

/** 登录代次改变时立即清除旧对话，迟到的网络响应也不能重新写回。 */
useAuthStore.subscribe((state, previous) => {
  if (
    state.user?.id !== previous.user?.id ||
    state.sessionVersion !== previous.sessionVersion ||
    !state.isAuthenticated
  ) {
    useAgentChatStore.getState().reset()
  }
})

export async function sendAgentMessage(configured: boolean, fallback: string): Promise<void> {
  const state = useAgentChatStore.getState()
  const content = state.input.trim()
  if (
    !useAuthStore.getState().isAuthenticated ||
    !configured ||
    !content ||
    busy(state) ||
    state.pendingActions.length
  )
    return
  const generation = state.generation
  const messages = [...state.messages, message('user', content)]
  useAgentChatStore.setState({ input: '', messages, isSending: true, operationError: null })
  try {
    const response = await agentChatService.chat(
      messages.slice(-30).map(({ role, content }) => ({ role, content })),
      state.agentId
    )
    if (useAgentChatStore.getState().generation !== generation) return
    useAgentChatStore.setState((current) => ({
      messages: [...current.messages, message('assistant', response.message.content)],
      pendingActions: response.pending_actions,
    }))
  } catch (error) {
    if (useAgentChatStore.getState().generation !== generation) return
    useAgentChatStore.setState((current) => ({
      messages: [...current.messages, message('assistant', errorText(error, fallback), 'error')],
    }))
  } finally {
    if (useAgentChatStore.getState().generation === generation)
      useAgentChatStore.setState({ isSending: false })
  }
}

export async function resolveAgentAction(
  actionId: string,
  confirm: boolean,
  fallback: string,
  cancelledMessage: string
): Promise<boolean> {
  const state = useAgentChatStore.getState()
  const action = state.pendingActions.find((item) => item.id === actionId)
  if (!useAuthStore.getState().isAuthenticated || !action || busy(state)) return false
  const generation = state.generation
  useAgentChatStore.setState({ confirmingActionId: actionId, operationError: null })
  try {
    const response = confirm
      ? await agentChatService.confirmAction(action)
      : await agentChatService.cancelAction(action)
    if (useAgentChatStore.getState().generation !== generation) return false
    useAgentChatStore.setState((current) => ({
      pendingActions: current.pendingActions.filter((item) => item.id !== actionId),
      messages: [
        ...current.messages,
        message('assistant', response?.message ?? cancelledMessage, confirm ? 'success' : 'normal'),
      ],
    }))
    return confirm
  } catch (error) {
    if (useAgentChatStore.getState().generation === generation)
      useAgentChatStore.setState({ operationError: errorText(error, fallback) })
    return false
  } finally {
    if (useAgentChatStore.getState().generation === generation)
      useAgentChatStore.setState({ confirmingActionId: null })
  }
}

export async function clearAgentConversation(fallback: string): Promise<void> {
  const state = useAgentChatStore.getState()
  if (busy(state)) return
  const generation = state.generation
  useAgentChatStore.setState({ isClearing: true, operationError: null })
  const results = await Promise.allSettled(
    state.pendingActions.map((action) => agentChatService.cancelAction(action))
  )
  if (useAgentChatStore.getState().generation !== generation) return
  const remaining = state.pendingActions.filter((_, index) => results[index]?.status === 'rejected')
  // 取消失败时保留确认卡，避免把仍可执行的动作藏起来。
  if (remaining.length) {
    useAgentChatStore.setState({
      pendingActions: remaining,
      isClearing: false,
      operationError: fallback,
    })
    return
  }
  useAgentChatStore.setState({
    ...initialConversation(),
    agentId: state.agentId,
    generation: generation + 1,
  })
}
