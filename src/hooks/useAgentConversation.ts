import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { useAuthStore } from '@/stores/authStore'
import {
  clearAgentConversation,
  resolveAgentAction,
  sendAgentMessage,
  useAgentChatStore,
} from '@/stores/agentChatStore'
import { agentChatService, type PendingAgentAction } from '@/services/agent-chat'
import { usePlugins } from '@/plugins/context'

/** 浮动对话框和完整聊天页共用请求、草稿、回复与确认卡。 */
export function useAgentConversation() {
  const state = useAgentChatStore()
  const { t } = useTranslation('agent')
  const userId = useAuthStore((auth) => auth.user?.id)
  const sessionVersion = useAuthStore((auth) => auth.sessionVersion)
  const { directory } = usePlugins()
  const queryClient = useQueryClient()
  const settings = useQuery({
    queryKey: ['agent-chat-settings', userId, sessionVersion],
    queryFn: agentChatService.getSettings,
    enabled: Boolean(userId),
    staleTime: 0,
    retry: 1,
  })
  const agents = [
    { id: 'markvault.agent', title: 'MarkVault' },
    ...(directory?.plugins
      .filter((plugin) => plugin.status === 'running' && plugin.origin !== 'builtin')
      .flatMap((plugin) =>
        plugin.manifest.contributes
          .filter((item) => item.kind === 'agent')
          .map((item) => ({
            id: plugin.manifest.id + '/' + item.id,
            title: item.title ?? plugin.manifest.name,
          }))
      ) ?? []),
  ]
  const available = agents.some((agent) => agent.id === state.agentId)
  const isConfigured =
    available &&
    (state.agentId !== 'markvault.agent' ||
      Boolean(
        settings.data?.hasPluginProvider || (settings.data?.enabled && settings.data.hasApiKey)
      ))
  const isBusy = state.isSending || state.isClearing || Boolean(state.confirmingActionId)
  const hasPendingActions = state.pendingActions.length > 0
  const resolveAction = async (action: PendingAgentAction, confirm: boolean) => {
    const changed = await resolveAgentAction(
      action.id,
      confirm,
      t(confirm ? 'chat.confirmFailed' : 'chat.cancelFailed'),
      t('chat.actionCancelled', { action: action.title })
    )
    if (changed) await queryClient.invalidateQueries()
  }
  return {
    ...state,
    agents,
    settings,
    available,
    isConfigured,
    isBusy,
    hasPendingActions,
    canSend: isConfigured && !hasPendingActions && !isBusy,
    send: () => sendAgentMessage(isConfigured, t('chat.sendFailed')),
    clear: () => clearAgentConversation(t('chat.cancelFailed')),
    resolveAction,
  }
}
