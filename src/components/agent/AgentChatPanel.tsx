import { useEffect, useId, useRef, type KeyboardEvent } from 'react'
import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import {
  ArrowUp,
  ArrowUpRight,
  Bot,
  Check,
  ChevronDown,
  LoaderCircle,
  Pin,
  Plus,
  Settings2,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react'
import { DropdownMenu } from '@/components/common/DropdownMenu'
import { useAgentConversation } from '@/hooks/useAgentConversation'
import { useExperimentalFeatures } from '@/contexts/ExperimentalFeaturesContext'
import {
  LiquidGlassButton,
  LiquidGlassSurface,
} from '../../../plugins/builtin/liquid-glass/LiquidGlass'

export function AgentChatPanel({
  floating = false,
  onClose,
  onExpand,
  titleId,
}: {
  floating?: boolean
  onClose?: () => void
  onExpand?: () => void
  titleId?: string
}) {
  const { t } = useTranslation('agent')
  const chat = useAgentConversation()
  const { motion } = useExperimentalFeatures()
  const inputId = useId()
  const hintId = useId()
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const logRef = useRef<HTMLDivElement>(null)
  const prompts = t('chat.examples', { returnObjects: true }) as string[]
  const agentTitle =
    chat.agents.find((agent) => agent.id === chat.agentId)?.title ?? t('floating.unavailable')
  const status = chat.settings.isPending
    ? t('chat.statusChecking')
    : chat.isConfigured
      ? t('chat.statusReady')
      : t('chat.statusSetupRequired')

  useEffect(() => {
    const log = logRef.current
    if (log) log.scrollTo({ top: log.scrollHeight, behavior: motion.active ? 'smooth' : 'auto' })
  }, [chat.messages.length, chat.pendingActions.length, chat.isSending, motion.active])

  useEffect(() => {
    const field = inputRef.current
    if (!field) return
    field.style.height = 'auto'
    field.style.height = `${Math.min(field.scrollHeight, 120)}px`
  }, [chat.input])

  const compose = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    // 中文候选词确认时 Enter 属于输入法，不能顺带发送半句话。
    if (event.nativeEvent.isComposing || event.keyCode === 229) return
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault()
      void chat.send()
    }
  }

  return (
    <div
      className={`agent-conversation ${floating ? 'agent-conversation--floating' : 'agent-conversation--page'}`}
    >
      <header className="agent-conversation__header">
        <span className="agent-avatar" aria-hidden="true">
          <Bot size={20} strokeWidth={1.8} />
        </span>
        <div className="agent-conversation__identity">
          <h2 id={titleId}>{t('floating.title')}</h2>
          <DropdownMenu
            align="left"
            zIndex={70}
            trigger={
              <button
                type="button"
                className="agent-conversation__selector"
                aria-label={t('floating.selectAgent')}
                aria-haspopup="menu"
                disabled={chat.isBusy || chat.hasPendingActions}
              >
                <span>{agentTitle}</span>
                <ChevronDown size={12} aria-hidden="true" />
              </button>
            }
            items={chat.agents.map((agent) => ({
              label: agent.title,
              selected: chat.agentId === agent.id,
              onClick: () => chat.selectAgent(agent.id),
            }))}
          />
        </div>
        <div className="agent-conversation__controls">
          {floating && (
            <LiquidGlassButton
              className="agent-icon-button"
              aria-label={t(chat.pinned ? 'floating.unpin' : 'floating.pin')}
              title={t(chat.pinned ? 'floating.unpin' : 'floating.pin')}
              aria-pressed={chat.pinned}
              tone={chat.pinned ? 'primary' : 'neutral'}
              onClick={() => chat.setPinned(!chat.pinned)}
            >
              <Pin size={16} aria-hidden="true" />
            </LiquidGlassButton>
          )}
          <LiquidGlassButton
            className="agent-icon-button"
            aria-label={t('floating.newChat')}
            title={t('floating.newChat')}
            disabled={chat.isBusy || (!chat.messages.length && !chat.input)}
            onClick={() => {
              void chat.clear()
              inputRef.current?.focus()
            }}
          >
            <Plus size={18} aria-hidden="true" />
          </LiquidGlassButton>
          {floating && (
            <LiquidGlassButton
              className="agent-icon-button"
              aria-label={t('floating.close')}
              title={t('floating.close')}
              onClick={onClose}
            >
              <X size={17} aria-hidden="true" />
            </LiquidGlassButton>
          )}
        </div>
      </header>

      <div className="agent-conversation__status">
        <span className="agent-connection" data-ready={chat.isConfigured || undefined}>
          <i aria-hidden="true" />
          {status}
        </span>
        <span className="agent-conversation__model" title={chat.settings.data?.model}>
          {chat.settings.data?.model}
        </span>
        {chat.hasPendingActions && (
          <span className="agent-pending-count">
            {t('chat.pendingCount', { count: chat.pendingActions.length })}
          </span>
        )}
      </div>

      <div
        ref={logRef}
        className="agent-conversation__log"
        role="log"
        aria-live="polite"
        aria-label={t('chat.messageList')}
      >
        {chat.messages.length === 0 && (
          <div className="agent-welcome">
            <div className="agent-welcome__orb" aria-hidden="true">
              <Bot size={32} strokeWidth={1.5} />
              <span />
            </div>
            <p className="agent-welcome__eyebrow">MARKVAULT ASSISTANT</p>
            <h3>{t('floating.welcome')}</h3>
            <p>{t('floating.description')}</p>
            <div className="agent-suggestions">
              {prompts.slice(0, 3).map((prompt) => (
                <button
                  type="button"
                  key={prompt}
                  onClick={() => {
                    chat.setInput(prompt)
                    inputRef.current?.focus()
                  }}
                  disabled={!chat.canSend}
                >
                  <span>{prompt}</span>
                  <ArrowUpRight size={15} aria-hidden="true" />
                </button>
              ))}
            </div>
          </div>
        )}

        {chat.messages.map((message) => (
          <article
            key={message.id}
            className="agent-bubble"
            data-role={message.role}
            data-tone={message.tone}
          >
            <span className="sr-only">
              {message.role === 'user' ? t('floating.you') : agentTitle}：
            </span>
            {message.content}
          </article>
        ))}

        {chat.pendingActions.map((action) => (
          <article
            className="agent-approval"
            key={action.id}
            data-destructive={action.destructive || undefined}
          >
            <div className="agent-approval__label">
              {action.destructive ? (
                <Trash2 size={15} aria-hidden="true" />
              ) : (
                <ShieldCheck size={15} aria-hidden="true" />
              )}
              {t('chat.approvalRequired')}
            </div>
            <h3>{action.title}</h3>
            <p>{action.summary}</p>
            <p className="agent-approval__hint">
              {t(action.destructive ? 'chat.destructiveHint' : 'chat.confirmHint')}
            </p>
            <details>
              <summary>{t('chat.actionDetails')}</summary>
              <pre>{JSON.stringify(action.arguments, null, 2)}</pre>
            </details>
            <div className="agent-approval__buttons">
              <LiquidGlassButton
                className="agent-text-button"
                tone={action.destructive ? 'danger' : 'primary'}
                disabled={chat.isBusy}
                onClick={() => void chat.resolveAction(action, true)}
              >
                <Check size={16} aria-hidden="true" />
                {t(chat.confirmingActionId === action.id ? 'chat.confirming' : 'chat.confirm')}
              </LiquidGlassButton>
              <LiquidGlassButton
                className="agent-text-button"
                disabled={chat.isBusy}
                onClick={() => void chat.resolveAction(action, false)}
              >
                {t('chat.cancel')}
              </LiquidGlassButton>
            </div>
          </article>
        ))}

        {chat.isSending && (
          <div className="agent-thinking" role="status">
            <span aria-hidden="true">
              <i />
              <i />
              <i />
            </span>
            {t('chat.thinking')}
          </div>
        )}
      </div>

      {chat.operationError && (
        <p role="alert" className="agent-inline-error">
          {chat.operationError}
        </p>
      )}
      {chat.settings.isError && (
        <div role="alert" className="agent-setup">
          <span>{t('chat.settingsLoadFailed')}</span>
          <button type="button" onClick={() => void chat.settings.refetch()}>
            {t('floating.retry')}
          </button>
        </div>
      )}
      {!chat.settings.isPending && !chat.settings.isError && !chat.isConfigured && (
        <div className="agent-setup" role="status">
          <span>{t(chat.available ? 'floating.setup' : 'floating.unavailable')}</span>
          <Link to="/settings/general?section=ai" onClick={onClose}>
            {t('chat.configureNow')}
            <ArrowUpRight size={14} aria-hidden="true" />
          </Link>
        </div>
      )}

      <form
        className="agent-composer"
        onSubmit={(event) => {
          event.preventDefault()
          void chat.send()
        }}
      >
        <div className="agent-composer__field lg-surface lg-surface--search">
          <LiquidGlassSurface kind="search" />
          <label className="sr-only" htmlFor={inputId}>
            {t('chat.inputLabel')}
          </label>
          <textarea
            ref={inputRef}
            id={inputId}
            rows={1}
            maxLength={8000}
            value={chat.input}
            onChange={(event) => chat.setInput(event.target.value)}
            onKeyDown={compose}
            disabled={!chat.canSend}
            aria-describedby={hintId}
            placeholder={t(
              chat.hasPendingActions
                ? 'chat.placeholderPending'
                : chat.isConfigured
                  ? 'floating.placeholder'
                  : 'chat.placeholderDisabled'
            )}
          />
          <LiquidGlassButton
            type="submit"
            className="agent-send-button"
            tone="primary"
            disabled={!chat.canSend || !chat.input.trim()}
            aria-label={t('chat.send')}
            title={t('chat.send')}
          >
            {chat.isSending ? (
              <LoaderCircle size={18} className="animate-spin" aria-hidden="true" />
            ) : (
              <ArrowUp size={19} aria-hidden="true" />
            )}
          </LiquidGlassButton>
        </div>
        <div className="agent-composer__footer">
          <span id={hintId}>
            {t(chat.hasPendingActions ? 'chat.resolvePendingHint' : 'floating.inputHint')}
          </span>
          <Link
            to="/settings/general?section=ai"
            aria-label={t('chat.settings')}
            title={t('chat.settings')}
            onClick={onClose}
          >
            <Settings2 size={14} aria-hidden="true" />
          </Link>
          {floating && (
            <button
              type="button"
              aria-label={t('floating.expand')}
              title={t('floating.expand')}
              onClick={onExpand}
            >
              <ArrowUpRight size={15} aria-hidden="true" />
            </button>
          )}
        </div>
      </form>
    </div>
  )
}
