import { lazy, Suspense, useCallback, useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useLocation, useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Bot, LoaderCircle, X } from 'lucide-react'
import { useAuthStore } from '@/stores/authStore'
import { useAgentChatStore } from '@/stores/agentChatStore'
import { useBuiltinPluginRunning } from '@/plugins/context'
import { useAgentGlassPopup } from './useAgentGlassPopup'
import './floating-agent.css'

const AgentChatPanel = lazy(() =>
  import('./AgentChatPanel').then((module) => ({ default: module.AgentChatPanel }))
)
const canvasStyle = {
  position: 'absolute',
  zIndex: -1,
  maxWidth: 'none',
  width: 0,
  height: 0,
  pointerEvents: 'none',
} as const

export function FloatingAgent() {
  const authenticated = useAuthStore((state) => state.isAuthenticated)
  const session = useAuthStore((state) => state.sessionVersion)
  const enabled = useBuiltinPluginRunning('agent')
  const { pathname } = useLocation()
  if (
    !authenticated ||
    !enabled ||
    pathname === '/login' ||
    pathname === '/register' ||
    pathname.startsWith('/share/') ||
    pathname === '/agent' ||
    pathname === '/agent/chat'
  )
    return null
  return <AgentLauncher key={session} />
}

function AgentLauncher() {
  const { t } = useTranslation('agent')
  const navigate = useNavigate()
  const open = useAgentChatStore((state) => state.open)
  const pinned = useAgentChatStore((state) => state.pinned)
  const sending = useAgentChatStore((state) => state.isSending)
  const pending = useAgentChatStore((state) => state.pendingActions.length)
  const setOpen = useAgentChatStore((state) => state.setOpen)
  const [closing, setClosing] = useState(false)
  const present = open || closing
  const glass = useAgentGlassPopup(present)
  const trigger = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLElement>(null)
  const panelId = useId()
  const titleId = useId()

  const close = useCallback(
    (restoreFocus = true) => {
      setClosing(true)
      setOpen(false)
      if (restoreFocus) trigger.current?.focus({ preventScroll: true })
    },
    [setOpen]
  )

  useEffect(() => {
    if (!closing || open) return
    const hold = glass.hold.current
    const finish = () => setClosing(false)
    hold?.addEventListener('animationend', finish)
    const timeout = window.setTimeout(finish, glass.animated ? (glass.active ? 1000 : 240) : 0)
    return () => {
      hold?.removeEventListener('animationend', finish)
      window.clearTimeout(timeout)
    }
  }, [closing, open, glass.active, glass.animated, glass.hold])

  useEffect(() => {
    if (!open) return
    // 非模态浮窗不锁住页面；打开时聚焦标题区，避免手机自动弹出键盘。
    panel.current?.focus({ preventScroll: true })
  }, [open])

  useEffect(() => {
    if (!open) return
    const outside = (event: PointerEvent) => {
      if (pinned || !(event.target instanceof Element)) return
      if (
        panel.current?.contains(event.target) ||
        trigger.current?.contains(event.target) ||
        event.target.closest('[role="menu"], [data-glass-popup]')
      )
        return
      close(false)
    }
    const escape = (event: KeyboardEvent) => {
      if (
        event.key === 'Escape' &&
        !document.querySelector('[role="menu"], [role="dialog"][aria-modal="true"]')
      ) {
        event.preventDefault()
        close()
      }
    }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('keydown', escape)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('keydown', escape)
    }
  }, [open, pinned, close])

  return createPortal(
    <div className="agent-float" data-open={open || undefined}>
      {present && (
        <section
          ref={panel}
          id={panelId}
          role="dialog"
          aria-modal="false"
          aria-labelledby={titleId}
          aria-hidden={!open || undefined}
          tabIndex={-1}
          {...(!open ? { inert: '' } : {})}
          className="agent-float-panel"
          data-glass-popup={glass.active ? '' : undefined}
          data-glass-skip=""
          data-side="left"
          data-open={open ? '' : undefined}
          data-ending-style={!open ? '' : undefined}
        >
          {glass.active && (
            <>
              <canvas ref={glass.panel} aria-hidden="true" style={canvasStyle} />
              <span ref={glass.hold} aria-hidden="true" data-glass-hold="" />
              <span ref={glass.shadow} aria-hidden="true" className="agent-float-shadow" />
            </>
          )}
          <div className="agent-float-panel__content" data-glass-list="">
            <Suspense
              fallback={
                <div className="agent-loading" role="status">
                  <LoaderCircle className="animate-spin" size={22} />
                  {t('chat.statusChecking')}
                </div>
              }
            >
              <AgentChatPanel
                floating
                titleId={titleId}
                onClose={() => close()}
                onExpand={() => {
                  setClosing(false)
                  setOpen(false)
                  navigate('/agent/chat')
                }}
              />
            </Suspense>
          </div>
        </section>
      )}
      <button
        ref={trigger}
        type="button"
        className="agent-float-trigger"
        aria-label={t(open ? 'floating.close' : 'floating.open')}
        title={t(open ? 'floating.close' : 'floating.open')}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-controls={present ? panelId : undefined}
        onClick={() => {
          if (open) close()
          else {
            setClosing(false)
            setOpen(true)
          }
        }}
      >
        {glass.active && <canvas ref={glass.anchor} aria-hidden="true" style={canvasStyle} />}
        <span className="agent-float-trigger__icon" aria-hidden="true">
          {open ? (
            <X size={23} />
          ) : sending ? (
            <LoaderCircle className="animate-spin" size={23} />
          ) : (
            <Bot size={27} strokeWidth={1.7} />
          )}
        </span>
        {!open && pending > 0 && (
          <span
            className="agent-float-trigger__badge"
            aria-label={t('chat.pendingCount', { count: pending })}
          >
            {pending}
          </span>
        )}
      </button>
    </div>,
    document.body
  )
}
