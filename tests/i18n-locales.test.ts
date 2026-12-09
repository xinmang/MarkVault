import { readFileSync, readdirSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const root = fileURLToPath(new URL('..', import.meta.url))
const localeDir = join(root, 'src/i18n/locales')
const LANGUAGES = ['en', 'zh-CN'] as const
const PLURAL_SUFFIX = /_(zero|one|two|few|many|other)$/

/** 扫描原始 JSON 文本，找出同一对象内的重复键；JSON.parse 会静默保留最后一个值。 */
function findDuplicateKeys(text: string): string[] {
  type Frame = {
    object: boolean
    keys: Set<string>
    expectKey: boolean
    path: string[]
    last?: string
  }
  const duplicates: string[] = []
  const stack: Frame[] = []
  for (let index = 0; index < text.length; index++) {
    const char = text[index]
    if (char === '"') {
      let end = index + 1
      let value = ''
      while (text[end] !== '"') {
        if (text[end] === '\\') {
          value += text.slice(end, end + 2)
          end += 2
        } else {
          value += text[end++]
        }
      }
      const top = stack[stack.length - 1]
      if (top?.object && top.expectKey) {
        if (top.keys.has(value)) duplicates.push([...top.path, value].join('.'))
        top.keys.add(value)
        top.expectKey = false
        top.last = value
      }
      index = end
    } else if (char === '{' || char === '[') {
      const parent = stack[stack.length - 1]
      const path = parent ? (parent.object ? [...parent.path, parent.last ?? ''] : parent.path) : []
      stack.push({ object: char === '{', keys: new Set(), expectKey: char === '{', path })
    } else if (char === '}' || char === ']') {
      stack.pop()
    } else if (char === ',') {
      const top = stack[stack.length - 1]
      if (top?.object) top.expectKey = true
    }
  }
  return duplicates
}

const flatten = (value: Record<string, unknown>, prefix = ''): string[] =>
  Object.entries(value).flatMap(([key, child]) =>
    child && typeof child === 'object' && !Array.isArray(child)
      ? flatten(child as Record<string, unknown>, prefix + key + '.')
      : [prefix + key]
  )

const namespaces = readdirSync(join(localeDir, 'en')).map((file) => file.replace(/\.json$/, ''))
const raw = Object.fromEntries(
  LANGUAGES.map((lang) => [
    lang,
    Object.fromEntries(
      namespaces.map((ns) => [ns, readFileSync(join(localeDir, lang, ns + '.json'), 'utf8')])
    ),
  ])
) as Record<(typeof LANGUAGES)[number], Record<string, string>>
const keys = Object.fromEntries(
  LANGUAGES.map((lang) => [
    lang,
    Object.fromEntries(namespaces.map((ns) => [ns, new Set(flatten(JSON.parse(raw[lang][ns]!)))])),
  ])
) as Record<(typeof LANGUAGES)[number], Record<string, Set<string>>>

/** 键存在，或是复数形式的基础键，或指向一个对象（returnObjects）。 */
function hasKey(lang: (typeof LANGUAGES)[number], ns: string, key: string) {
  const set = keys[lang][ns]
  if (!set) return false
  if (set.has(key)) return true
  for (const candidate of set) {
    if (candidate.replace(PLURAL_SUFFIX, '') === key || candidate.startsWith(key + '.')) return true
  }
  return false
}

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) return sourceFiles(full)
    return /\.tsx?$/.test(entry.name) ? [full] : []
  })
}

describe('语言资源', () => {
  it('同一对象内没有重复键，避免后写的块静默覆盖前面的翻译', () => {
    const problems = LANGUAGES.flatMap((lang) =>
      namespaces.flatMap((ns) =>
        findDuplicateKeys(raw[lang][ns]!).map((key) => `${lang}/${ns}: ${key}`)
      )
    )
    expect(problems).toEqual([])
  })

  it('中英文键集一致（复数后缀按基础键比较）', () => {
    const normalize = (set: Set<string>) =>
      new Set([...set].map((key) => key.replace(PLURAL_SUFFIX, '')))
    const problems = namespaces.flatMap((ns) => {
      const en = normalize(keys.en[ns]!)
      const zh = normalize(keys['zh-CN'][ns]!)
      return [
        ...[...zh].filter((key) => !en.has(key)).map((key) => `en 缺少 ${ns}:${key}`),
        ...[...en].filter((key) => !zh.has(key)).map((key) => `zh-CN 缺少 ${ns}:${key}`),
      ]
    })
    expect(problems).toEqual([])
  })

  it('代码中以字面量引用的翻译键在两种语言中都存在', () => {
    const problems: string[] = []
    for (const file of [
      ...sourceFiles(join(root, 'src')),
      ...sourceFiles(join(root, 'plugins/builtin')),
    ]) {
      const code = readFileSync(file, 'utf8')
      const hooks = [...code.matchAll(/useTranslation\(([^)]*)\)/g)].map((match) =>
        match[1]!.trim()
      )
      if (!hooks.length) continue
      // 命名空间来自变量时无法静态判定，跳过整个文件
      if (hooks.some((arg) => arg !== '' && !/^['"][\w-]+['"]$/.test(arg))) continue
      const declared = new Set(hooks.map((arg) => (arg === '' ? 'common' : arg.slice(1, -1))))
      // 同一文件声明了多个命名空间时，裸键归属不确定，只检查显式指定命名空间的调用
      const defaultNs = declared.size === 1 ? [...declared][0] : undefined
      for (const match of code.matchAll(/\bt\(\s*'([\w.:-]+)'(\s*,\s*\{[^}]*\})?/g)) {
        let key = match[1]!
        let ns = /\bns:\s*'([\w-]+)'/.exec(match[2] ?? '')?.[1] ?? defaultNs
        if (key.includes(':')) [ns, key] = key.split(':') as [string, string]
        // 以点结尾的是拼接动态键的前缀，跳过
        if (!ns || key.endsWith('.')) continue
        for (const lang of LANGUAGES) {
          if (!hasKey(lang, ns, key)) problems.push(`${relative(root, file)}: ${lang} ${ns}:${key}`)
        }
      }
    }
    expect(problems).toEqual([])
  })
})
