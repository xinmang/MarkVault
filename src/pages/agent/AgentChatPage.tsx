import { AgentChatPanel } from '@/components/agent/AgentChatPanel'
import '@/components/agent/floating-agent.css'

/** 旧地址仍可直接访问，并与右下角浮窗共享当前对话。 */
export function AgentChatPage() {
  return (
    <div className="agent-chat-workspace">
      <AgentChatPanel />
    </div>
  )
}
