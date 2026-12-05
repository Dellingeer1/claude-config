import type { Register } from 'claude-code'

const SLASH = new Set([
  'rs', 'c', 'h', 'cc', 'cpp', 'cxx', 'hpp', 'hh', 'm', 'mm', 'swift', 'go', 'java',
  'kt', 'kts', 'scala', 'cs', 'dart', 'zig', 'js', 'jsx', 'mjs', 'cjs', 'ts', 'tsx',
  'proto', 'metal', 'glsl', 'hlsl', 'wgsl', 'vert', 'frag', 'groovy', 'gradle', 'jsonc',
  'json5', 'php', 'scss', 'less', 'sol', 'v',
])
const CSS = new Set(['css'])
const HASH = new Set([
  'py', 'pyi', 'sh', 'bash', 'zsh', 'fish', 'rb', 'pl', 'pm', 'toml', 'yaml', 'yml', 'r',
  'mk', 'cmake', 'nix', 'ex', 'exs', 'tf', 'hcl', 'ps1', 'jl', 'cr', 'nim', 'conf',
  'cfg', 'ini', 'properties', 'awk', 'tcl', 'gd', 'coffee', 'dockerfile', 'mojo',
])
const DASH = new Set(['lua', 'sql', 'hs', 'elm', 'ada', 'adb'])
const SEMI = new Set(['lisp', 'clj', 'cljs', 'cljc', 'el', 'scm', 'rkt', 'asm', 's'])
const XML = new Set(['html', 'htm', 'xml', 'vue', 'svelte', 'xaml', 'plist'])
const NAMES = new Map([
  ['makefile', 'mk'], ['dockerfile', 'dockerfile'], ['gnumakefile', 'mk'], ['justfile', 'mk'],
  ['rakefile', 'rb'], ['gemfile', 'rb'], ['podfile', 'rb'], ['brewfile', 'rb'],
])
const BACKTICK_STRINGS = new Set(['js', 'jsx', 'mjs', 'cjs', 'ts', 'tsx', 'go', 'sh', 'bash', 'zsh'])
const SHELL_QUOTES = new Set(['sh', 'bash', 'zsh', 'fish', 'mk', 'dockerfile'])

const DIRECTIVE = new RegExp(
  '^(!|\\s*-\\*-|\\s*(shellcheck|noqa|type:\\s*ignore|pragma|pylint:|fmt:|isort:|mypy:|' +
    'eslint|prettier-ignore|@ts-|go:|nolint|swiftlint:|clang-format|NOLINT|' +
    'jshint|istanbul|c8 |webpackChunkName|@vite-ignore|#region|#endregion|' +
    'region\\b|endregion\\b|MARK:|sourceMappingURL|@flow|@jsx|language=|syntax=|' +
    'vim:|yaml-language-server))',
  'i',
)

export type Comments = Map<string, number>

export function langOf(path: string): string | undefined {
  const base = (path.split(/[\\/]/).pop() ?? '').toLowerCase()
  const named = NAMES.get(base)
  if (named) return named
  if (base.startsWith('dockerfile')) return 'dockerfile'
  const ext = base.includes('.') ? base.slice(base.lastIndexOf('.') + 1) : ''
  for (const group of [SLASH, CSS, HASH, DASH, SEMI, XML]) if (group.has(ext)) return ext
  return undefined
}

const stripStart = (s: string, chars: string) => {
  let start = 0
  while (start < s.length && chars.includes(s.charAt(start))) start++
  return s.slice(start)
}

const stripChars = (s: string, chars: string) => {
  let start = 0
  let end = s.length
  while (start < end && chars.includes(s.charAt(start))) start++
  while (end > start && chars.includes(s.charAt(end - 1))) end--
  return s.slice(start, end)
}

function skipString(text: string, i: number, quote: string): number {
  const n = text.length
  let j = i + 1
  while (j < n) {
    const ch = text[j]
    if (ch === '\\') {
      j += 2
      continue
    }
    if (ch === quote) return j + 1
    if (ch === '\n' && quote === "'") return j
    j++
  }
  return n
}

export function comments(text: string, lang: string): Comments {
  const out: Comments = new Map()
  const n = text.length
  const slash = SLASH.has(lang)
  const css = CSS.has(lang)
  const hash = HASH.has(lang)
  const xml = XML.has(lang)
  const py = lang === 'py' || lang === 'pyi'
  const rust = lang === 'rs'
  let i = 0
  let lineStart = true
  const find = (needle: string, from: number) => {
    const at = text.indexOf(needle, from)
    return at < 0 ? n : at
  }
  const add = (raw: string) => {
    const s = raw.trim()
    if (!s || DIRECTIVE.test(s)) return
    const key = s.replace(/\s+/g, ' ')
    out.set(key, (out.get(key) ?? 0) + 1)
  }
  const code = (next: number) => {
    i = next
    lineStart = false
  }

  while (i < n) {
    const c = text[i]
    const nxt = text[i + 1] ?? ''
    if (c === '\n') {
      lineStart = true
      i++
      continue
    }
    if (c === ' ' || c === '\t' || c === '\r') {
      i++
      continue
    }

    if (xml && text.startsWith('<!--', i)) {
      const end = find('-->', i + 4)
      add(text.slice(i + 4, end))
      i = end + 3
      continue
    }
    if ((slash || css) && c === '/' && nxt === '*') {
      const end = find('*/', i + 2)
      add(stripChars(text.slice(i + 2, end), '*! \n'))
      i = end + 2
      continue
    }
    if ((slash || xml) && c === '/' && nxt === '/') {
      const end = find('\n', i)
      add(stripStart(text.slice(i, end), '/!').trim())
      i = end
      continue
    }
    if (hash && c === '#') {
      const prev = i > 0 ? text.charAt(i - 1) : '\n'
      if (' \t\n;(|&'.includes(prev)) {
        const end = find('\n', i)
        const body = text.slice(i + 1, end)
        if (!(i === 0 && body.startsWith('!'))) add(body)
        i = end
        continue
      }
    }
    if (DASH.has(lang) && c === '-' && nxt === '-') {
      if (lang === 'lua' && text.startsWith('[[', i + 2)) {
        const end = find(']]', i + 4)
        add(text.slice(i + 4, end))
        i = end + 2
        continue
      }
      const end = find('\n', i)
      add(text.slice(i + 2, end))
      i = end
      continue
    }
    if (lang === 'hs' && text.startsWith('{-', i) && !text.startsWith('{-#', i)) {
      const end = find('-}', i + 2)
      add(text.slice(i + 2, end))
      i = end + 2
      continue
    }
    if (SEMI.has(lang) && c === ';') {
      const end = find('\n', i)
      add(stripStart(text.slice(i, end), ';'))
      i = end
      continue
    }

    if (rust && c === 'r') {
      const raw = /^r(#*)"/.exec(text.slice(i, i + 300))
      if (raw) {
        const close = '"' + raw[1]
        const end = text.indexOf(close, i + raw[0].length)
        code(end < 0 ? n : end + close.length)
        continue
      }
    }
    if (py && (text.startsWith('"""', i) || text.startsWith("'''", i))) {
      const quote = text.slice(i, i + 3)
      const end = find(quote, i + 3)
      if (lineStart) add(text.slice(i + 3, end))
      code(end + 3)
      continue
    }
    if (c === '"' || (c === '`' && BACKTICK_STRINGS.has(lang))) {
      code(skipString(text, i, c))
      continue
    }
    if (c === "'") {
      if (rust) {
        const char = /^'(\\(x[0-9a-fA-F]{2}|u\{[0-9a-fA-F]+\}|.)|[^\\'\n])'/.exec(text.slice(i, i + 16))
        code(char ? i + char[0].length : i + 1)
      } else if (SHELL_QUOTES.has(lang)) {
        const end = text.indexOf("'", i + 1)
        code(end < 0 ? n : end + 1)
      } else if (hash || slash || css || DASH.has(lang)) {
        code(skipString(text, i, "'"))
      } else {
        code(i + 1)
      }
      continue
    }
    code(i + 1)
  }
  return out
}

export function addedComments(before: string, after: string, lang: string): string[] {
  const old = comments(before, lang)
  const added: string[] = []
  for (const [text, count] of comments(after, lang)) {
    if (count > (old.get(text) ?? 0)) added.push(text)
  }
  return added
}

export function applyEdit(text: string, oldText: string, newText: string, replaceAll: boolean): string | undefined {
  if (!oldText) return text + newText
  const at = text.indexOf(oldText)
  if (at < 0) return undefined
  if (replaceAll) return text.split(oldText).join(newText)
  return text.slice(0, at) + newText + text.slice(at + oldText.length)
}

const deny = (path: string, added: string[]) =>
  `no-comments-guard: no está permitido agregar comentarios al código. Cambio rechazado en ${path}.\n` +
  'Regla del usuario: el código no lleva comentarios de ningún tipo (//, /* */, ///, //!, #, --, <!-- -->, docstrings).\n' +
  'Qué hacer: repite el mismo cambio sin estos comentarios nuevos:\n' +
  added.slice(0, 5).map(a => `  - ${a.slice(0, 120)}`).join('\n')

const orEmpty = (read: Promise<string>) => read.catch(() => '')

export const register: Register = on => {
  on('tool.call', { tool: 'Write' }, async ($, e, next) => {
    const lang = langOf(e.file_path)
    if (!lang) return next(e)
    const added = addedComments(await orEmpty($.fs.read(e.file_path)), e.content, lang)
    return added.length ? { deny: deny(e.file_path, added) } : next(e)
  }).catch(($, e, next) => next(e))

  on('tool.call', { tool: 'Edit' }, async ($, e, next) => {
    const lang = langOf(e.file_path)
    if (!lang) return next(e)
    let before = await orEmpty($.fs.read(e.file_path))
    let after = applyEdit(before, e.old_string, e.new_string, Boolean(e.replace_all))
    if (after === undefined) {
      before = e.old_string
      after = e.new_string
    }
    const added = addedComments(before, after, lang)
    return added.length ? { deny: deny(e.file_path, added) } : next(e)
  }).catch(($, e, next) => next(e))

  on('tool.call', { tool: 'NotebookEdit' }, ($, e, next) => {
    if (e.cell_type === 'markdown' || e.edit_mode === 'delete') return next(e)
    const added = addedComments('', e.new_source ?? '', 'py')
    return added.length ? { deny: deny(e.notebook_path, added) } : next(e)
  }).catch(($, e, next) => next(e))
}
