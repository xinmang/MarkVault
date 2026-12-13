export interface LifecycleSDK {
  onDispose(callback: () => Promise<void> | void): void
}
export interface LifecycleEvent {
  id: string
  version: string
  previousVersion: string | null
}
export type LifecycleHook = (sdk: LifecycleSDK, event: LifecycleEvent) => Promise<void> | void
export interface PluginSDK extends LifecycleSDK {
  /** 只在服务端会话激活期间注册，返回幂等的停止函数。 */
  every(intervalMs: number, callback: (signal: AbortSignal) => Promise<void> | void): () => void
  config(): Promise<Record<string, unknown>>
  storage: { get(key: string): Promise<unknown>; set(key: string, value: unknown): Promise<void> }
  call(tool: string, args: Record<string, unknown>): Promise<unknown>
  fetch(
    url: string,
    credential?: string,
    options?: { method?: 'GET' | 'POST'; body?: string }
  ): Promise<{ status: number; body: string }>
  model(messages: { role: 'user' | 'assistant'; content: string }[]): Promise<{ content: string }>
}
export interface PluginInstance {
  invoke(contribution: string, arguments_: Record<string, unknown>): Promise<unknown> | unknown
  dispose?(): Promise<void> | void
}
export type Activate = (sdk: PluginSDK) => PluginInstance | Promise<PluginInstance>
export interface PageSDK {
  /** 自动背景没有交互能力，交互画布只能由用户主动打开。 */
  readonly display: 'panel' | 'background' | 'canvas'
  call(method: string, args?: Record<string, unknown>): Promise<unknown>
}
