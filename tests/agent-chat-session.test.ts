import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  agentChatService,
  type AgentChatResponse,
  type PendingAgentAction,
} from '../src/services/agent-chat'
import { useAuthStore } from '../src/stores/authStore'
import {
  clearAgentConversation,
  resolveAgentAction,
  sendAgentMessage,
  useAgentChatStore,
} from '../src/stores/agentChatStore'
import type { User } from '../src/lib/types'

vi.mock('../src/services/agent-chat', () => ({
  agentChatService: {
    chat: vi.fn(),
    confirmAction: vi.fn(),
    cancelAction: vi.fn(),
  },
}))

const action = (id: string): PendingAgentAction => ({
  id,
  name: 'tags.create',
  title: '创建标签',
  summary: '新增待读标签',
  destructive: false,
  arguments: { name: '待读' },
  confirmation_token: 'test-only-' + id,
  expires_at: '2030-01-01T00:00:00Z',
})
const reply: AgentChatResponse = {
  message: { role: 'assistant', content: '已找到相关书签。' },
  pending_actions: [],
  model: 'test-model',
}

beforeEach(() => {
  vi.resetAllMocks()
  useAuthStore.setState({
    user: { id: 'test-user' } as User,
    isAuthenticated: true,
    sessionVersion: 1,
  })
  useAgentChatStore.getState().reset()
  vi.mocked(agentChatService.chat).mockResolvedValue(reply)
  vi.mocked(agentChatService.cancelAction).mockResolvedValue(undefined)
})

describe('浮动助手的会话', () => {
  it('收起、重开和切换展示方式都保留消息、草稿及待确认卡', () => {
    useAgentChatStore.setState({
      messages: [{ id: 'hello', role: 'user', content: '找一下书签' }],
      pendingActions: [action('1')],
      input: '下一句草稿',
    })
    useAgentChatStore.getState().setOpen(true)
    useAgentChatStore.getState().setPinned(true)
    useAgentChatStore.getState().setOpen(false)
    useAgentChatStore.getState().setOpen(true)
    const state = useAgentChatStore.getState()
    expect(state.input).toBe('下一句草稿')
    expect(state.messages).toHaveLength(1)
    expect(state.pendingActions).toHaveLength(1)
    expect(state.pinned).toBe(true)
  })

  it('发送时锁定，重复触发不会产生第二个请求，收起后仍接收回复', async () => {
    let finish!: (value: AgentChatResponse) => void
    vi.mocked(agentChatService.chat).mockReturnValue(
      new Promise((resolve) => {
        finish = resolve
      })
    )
    useAgentChatStore.getState().setInput('你好')
    const first = sendAgentMessage(true, '发送失败')
    useAgentChatStore.getState().setInput('第二句')
    await sendAgentMessage(true, '发送失败')
    useAgentChatStore.getState().setOpen(false)
    finish(reply)
    await first
    expect(agentChatService.chat).toHaveBeenCalledOnce()
    expect(useAgentChatStore.getState().messages.map((item) => item.content)).toEqual([
      '你好',
      reply.message.content,
    ])
  })

  it('未配置、未登录和待确认时不能发送', async () => {
    useAgentChatStore.getState().setInput('查找收藏')
    await sendAgentMessage(false, '失败')
    useAgentChatStore.setState({ pendingActions: [action('1')] })
    await sendAgentMessage(true, '失败')
    useAuthStore.setState({ isAuthenticated: false })
    useAgentChatStore.getState().setInput('查找收藏')
    await sendAgentMessage(true, '失败')
    expect(agentChatService.chat).not.toHaveBeenCalled()
  })

  it('账号或登录代次变化时清理对话，旧响应不能带回消息和确认令牌', async () => {
    let finish!: (value: AgentChatResponse) => void
    vi.mocked(agentChatService.chat).mockReturnValue(
      new Promise((resolve) => {
        finish = resolve
      })
    )
    useAgentChatStore.getState().setInput('旧账号问题')
    const pending = sendAgentMessage(true, '失败')
    useAuthStore.setState({ user: { id: 'new-user' } as User, sessionVersion: 2 })
    finish({ ...reply, pending_actions: [action('old')] })
    await pending
    expect(useAgentChatStore.getState().messages).toEqual([])
    expect(useAgentChatStore.getState().pendingActions).toEqual([])
    expect(useAgentChatStore.getState().open).toBe(false)
  })

  it('发送失败保留用户消息并展示错误，下次可以继续发送', async () => {
    vi.mocked(agentChatService.chat).mockRejectedValueOnce(new Error('连接超时'))
    useAgentChatStore.getState().setInput('帮我查找')
    await sendAgentMessage(true, '失败')
    expect(useAgentChatStore.getState().messages.at(-1)).toMatchObject({
      content: '连接超时',
      tone: 'error',
    })
    expect(useAgentChatStore.getState().isSending).toBe(false)
  })

  it('更换助手会开始新会话，存在待确认动作时不能更换', () => {
    useAgentChatStore.setState({ pendingActions: [action('1')] })
    useAgentChatStore.getState().selectAgent('example.agent')
    expect(useAgentChatStore.getState().agentId).toBe('markvault.agent')
    useAgentChatStore.setState({ pendingActions: [], input: '草稿' })
    useAgentChatStore.getState().selectAgent('example.agent')
    expect(useAgentChatStore.getState().agentId).toBe('example.agent')
    expect(useAgentChatStore.getState().input).toBe('')
  })

  it('确认只执行当前待处理动作一次，成功后移除确认卡', async () => {
    let finish!: (value: Awaited<ReturnType<typeof agentChatService.confirmAction>>) => void
    vi.mocked(agentChatService.confirmAction).mockReturnValue(
      new Promise((resolve) => {
        finish = resolve
      })
    )
    useAgentChatStore.setState({ pendingActions: [action('1')] })
    const first = resolveAgentAction('1', true, '失败', '已取消')
    await resolveAgentAction('1', true, '失败', '已取消')
    finish({
      action: { name: 'tags.create', title: '创建标签', summary: '待读' },
      result: {},
      data_changed: true,
      message: '标签已创建',
    })
    expect(await first).toBe(true)
    expect(agentChatService.confirmAction).toHaveBeenCalledOnce()
    expect(useAgentChatStore.getState().pendingActions).toEqual([])
  })

  it('确认失败保留确认卡，取消不会执行写入', async () => {
    vi.mocked(agentChatService.confirmAction).mockRejectedValue(new Error('确认失败'))
    useAgentChatStore.setState({ pendingActions: [action('1')] })
    await resolveAgentAction('1', true, '失败', '已取消')
    expect(useAgentChatStore.getState().pendingActions).toHaveLength(1)
    expect(useAgentChatStore.getState().operationError).toBe('确认失败')
    await resolveAgentAction('1', false, '失败', '已取消')
    expect(agentChatService.confirmAction).toHaveBeenCalledOnce()
    expect(agentChatService.cancelAction).toHaveBeenCalledOnce()
    expect(useAgentChatStore.getState().messages.at(-1)?.content).toBe('已取消')
  })

  it('新对话先取消待处理动作；取消失败的卡片仍可见', async () => {
    vi.mocked(agentChatService.cancelAction)
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error('无法取消'))
    useAgentChatStore.setState({ pendingActions: [action('1'), action('2')], input: '草稿' })
    await clearAgentConversation('部分操作未取消')
    expect(useAgentChatStore.getState().pendingActions.map((item) => item.id)).toEqual(['2'])
    expect(useAgentChatStore.getState().input).toBe('草稿')
    expect(useAgentChatStore.getState().operationError).toBe('部分操作未取消')
    await clearAgentConversation('失败')
    expect(useAgentChatStore.getState().pendingActions).toEqual([])
    expect(useAgentChatStore.getState().input).toBe('')
  })
})
