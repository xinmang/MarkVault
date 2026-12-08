import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { describe, expect, it, vi } from 'vitest'

const page = readFileSync(new URL('../plugins/examples/notes/page.html', import.meta.url), 'utf8')
const source = page.match(/<script>([\s\S]*?)<\/script>/)![1]!

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (error: Error) => void
  const promise = new Promise<T>((yes, no) => {
    resolve = yes
    reject = no
  })
  return { promise, resolve, reject }
}

function mount() {
  const load = deferred<unknown>()
  const write = deferred<unknown>()
  const notes = { value: '', disabled: true }
  const save = { disabled: true, onclick: undefined as undefined | (() => Promise<void>) }
  const status = { textContent: '正在读取 / Loading' }
  const elements = { notes, save, status }
  const call = vi.fn((method: string) => (method === 'storage.get' ? load.promise : write.promise))
  runInNewContext(source, {
    document: { getElementById: (id: keyof typeof elements) => elements[id] },
    markvault: { call },
  })
  return { load, write, notes, save, status, call }
}

describe('便笺插件初始化顺序', () => {
  it('模板在脚本执行前已禁用编辑和保存，防止加载时抢先输入', () => {
    expect(page).toMatch(/<textarea[^>]*id="notes"[^>]*disabled/)
    expect(page).toMatch(/<button[^>]*id="save"[^>]*disabled/)
  })

  it('延迟读取完成后才解锁；保存只提交读取之后的输入', async () => {
    const view = mount()
    expect(view.notes.disabled).toBe(true)
    expect(view.save.disabled).toBe(true)
    await view.save.onclick!()
    expect(view.call).toHaveBeenCalledTimes(1)
    view.load.resolve('之前的便笺')
    await view.load.promise
    expect(view.notes.value).toBe('之前的便笺')
    expect(view.notes.disabled).toBe(false)
    view.notes.value = '新便笺'
    const saving = view.save.onclick!()
    expect(view.save.disabled).toBe(true)
    await view.save.onclick!()
    expect(view.call).toHaveBeenCalledTimes(2)
    expect(view.call).toHaveBeenLastCalledWith('storage.set', { key: 'notes', value: '新便笺' })
    view.write.resolve(null)
    await saving
    expect(view.status.textContent).toBe('已保存 / Saved')
    expect(view.save.disabled).toBe(false)
  })

  it('首次没有保存内容时仍可开始编辑', async () => {
    const view = mount()
    view.load.resolve(null)
    await view.load.promise
    expect(view.notes.value).toBe('')
    expect(view.notes.disabled).toBe(false)
    expect(view.save.disabled).toBe(false)
  })

  it('读取失败时保留禁用状态，防止误把空内容覆盖到存储', async () => {
    const view = mount()
    view.load.reject(new Error('网络中断'))
    await view.load.promise.catch(() => undefined)
    await Promise.resolve()
    expect(view.notes.disabled).toBe(true)
    expect(view.save.disabled).toBe(true)
    expect(view.status.textContent).toContain('读取失败')
    await view.save.onclick!()
    expect(view.call).toHaveBeenCalledTimes(1)
  })
})
