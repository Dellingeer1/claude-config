import type { EngineInterface, Register } from 'claude-code'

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

const REGEX_LANGS = new Set(['js', 'jsx', 'mjs', 'cjs', 'ts', 'tsx'])
const REGEX_KEYWORDS = new Set([
  'return', 'typeof', 'case', 'do', 'else', 'in', 'of', 'new', 'delete', 'void', 'throw', 'yield', 'await', 'instanceof',
])

function regexEnd(text: string, i: number): number | undefined {
  let k = i - 1
  while (k >= 0 && /\s/.test(text.charAt(k))) k--
  const prev = k < 0 ? '' : text.charAt(k)
  if (/[\w$]/.test(prev)) {
    let s = k
    while (s >= 0 && /[\w$]/.test(text.charAt(s))) s--
    if (!REGEX_KEYWORDS.has(text.slice(s + 1, k + 1))) return undefined
  } else if (prev && ')]}"\'`<'.includes(prev)) return undefined
  let j = i + 1
  let inClass = false
  while (j < text.length) {
    const ch = text.charAt(j)
    if (ch === '\n') return undefined
    if (ch === '\\') {
      j += 2
      continue
    }
    if (ch === '[') inClass = true
    else if (ch === ']') inClass = false
    else if (ch === '/' && !inClass) {
      j++
      while (j < text.length && /[a-z]/i.test(text.charAt(j))) j++
      return j
    }
    j++
  }
  return undefined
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
  const regexLang = REGEX_LANGS.has(lang)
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

    if (regexLang && c === '/') {
      const end = regexEnd(text, i)
      if (end !== undefined) {
        code(end)
        continue
      }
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

const RULE =
  'Regla del usuario: el código no lleva comentarios de ningún tipo (//, /* */, ///, //!, #, --, <!-- -->, docstrings).\n'

const deny = (path: string, added: string[]) =>
  `no-comments-guard: no está permitido agregar comentarios al código. Cambio rechazado en ${path}.\n` +
  RULE +
  'Qué hacer: repite el mismo cambio sin estos comentarios nuevos:\n' +
  added.slice(0, 5).map(a => `  - ${a.slice(0, 120)}`).join('\n')

const FAILED =
  'no-comments-guard: no se pudo revisar si el cambio agrega comentarios y se bloquea por seguridad. Avísale al usuario.'
const FAILED_AFTER =
  'no-comments-guard: el comando se ejecutó, pero no se pudo revisar si dejó comentarios en el código. ' +
  'Revisa el diff y elimina los comentarios que haya antes de seguir.'

const summary = (added: string[]) => added.slice(0, 3).map(a => a.slice(0, 80)).join(' | ')

const leftBehind = (findings: string[], output: string) =>
  'no-comments-guard: el comando se ejecutó y dejó comentarios nuevos en el código. ' +
  'Elimínalos antes de seguir; el trabajo no está terminado mientras existan.\n' +
  RULE +
  findings.slice(0, 20).map(f => `  - ${f}`).join('\n') +
  (output ? `\n\nSalida del comando:\n${output.slice(0, 20000)}` : '')

const geminiNotice = (findings: string[]) =>
  'no-comments-guard: Gemini dejó comentarios nuevos en el código. Elimínalos antes de dar el trabajo por bueno.\n' +
  RULE +
  findings.slice(0, 20).map(f => `  - ${f}`).join('\n')

const orEmpty = (read: Promise<string>) => read.catch(() => '')

type Write = { path: string; content: string; append: boolean }
export type ShellPlan = { inline: Write[]; targets: string[]; agy?: string }

const HEREDOC_BODY = /(<<-?\s*(['"]?)([\w.-]+)\2[^\n]*)\n[\s\S]*?\n\t*\3(?=\s|\)|$)/g
const REDIRECT = /(?<![<>&=])\d*(>>?)(?!&)\s*(['"]?)([^\s'";&|<>()]+)\2/g
const TEE = /\btee\s+((?:-[a-z]+\s+)*)(['"]?)([^\s'";&|<>()-][^\s'";&|<>()]*)\2/g
const ECHO =
  /^(echo|printf)((?:\s+-[neE]+)*)((?:\s+(?:"(?:[^"\\]|\\.)*"|'[^']*'|[^\s;&|<>()"']+))+?)\s*(>>?)\s*(['"]?)([^\s'";&|<>()]+)\5$/
const MARKER = /\u0001(\d+)\u0001/
const MAY_WRITE =
  />|\b(?:tee|sed|gsed|perl|ruby|gawk|cp|mv|install|rsync|ditto|agy|set-content|add-content|out-file|copy-item|move-item)\b/i
const IN_PLACE = new Set(['sed', 'gsed', 'perl', 'ruby', 'gawk'])
const COPIERS = new Set(['cp', 'mv', 'install', 'rsync', 'ditto', 'copy-item', 'move-item'])
const PS_WRITERS = new Set(['set-content', 'add-content', 'out-file'])
const WRAPPERS = new Set(['sudo', 'env', 'command', 'exec', 'nohup', 'time', 'nice'])

const tokenize = (text: string) =>
  [...text.matchAll(/"(?:[^"\\]|\\.)*"|'[^']*'|\S+/g)].map(m => m[0].replace(/^(["'])([\s\S]*)\1$/, '$2'))

export function normalize(path: string): string {
  const absolute = path.startsWith('/')
  const parts: string[] = []
  for (const part of path.split('/')) {
    if (!part || part === '.') continue
    if (part === '..') parts.pop()
    else parts.push(part)
  }
  return (absolute ? '/' : '') + parts.join('/')
}

const resolve = (path: string, base: string, home: string) => {
  const expanded = path.replace(/^(?:~|\$HOME|\$\{HOME\})(?=\/|$)/, home)
  if (/^[A-Za-z]:[\\/]/.test(expanded)) return expanded
  return normalize(expanded.startsWith('/') ? expanded : `${base}/${expanded}`)
}

function programOf(tokens: string[]): [string, number] {
  const index = tokens.findIndex(t => !/^[A-Za-z_][A-Za-z0-9_]*=/.test(t) && !WRAPPERS.has(t))
  const name = (tokens[index] ?? '').split(/[\\/]/).pop() ?? ''
  return [name.toLowerCase().replace(/\.exe$/, ''), index]
}

const unescape = (text: string) => text.replace(/\\n/g, '\n').replace(/\\t/g, '\t')

export function planShell(command: string, cwd: string, home: string): ShellPlan {
  const plan: ShellPlan = { inline: [], targets: [] }
  const bodies: string[] = []
  const stripped = command.replace(HEREDOC_BODY, (all: string, header: string) => {
    bodies.push(`${all.slice(header.length + 1, all.lastIndexOf('\n'))}\n`)
    return `${header} \u0001${bodies.length - 1}\u0001`
  })
  let base = cwd
  for (const raw of stripped.split(/&&|\|\||[;\n|]/)) {
    const segment = raw.trim()
    if (!segment) continue
    const tokens = tokenize(segment)
    const [name, index] = programOf(tokens)
    const args = tokens.slice(index + 1)
    if (name === 'cd' || name === 'pushd' || name === 'set-location') {
      base = resolve(args.find(a => !a.startsWith('-')) ?? home, base, home)
      continue
    }
    if (name === 'agy') plan.agy = base
    const writes: Write[] = []
    for (const m of segment.matchAll(REDIRECT)) writes.push({ path: m[3] ?? '', content: '', append: m[1] === '>>' })
    for (const m of segment.matchAll(TEE)) writes.push({ path: m[3] ?? '', content: '', append: /-[a-z]*a/.test(m[1] ?? '') })
    const marker = MARKER.exec(segment)
    const echo = marker ? null : ECHO.exec(segment)
    for (const w of writes) {
      if (!langOf(w.path)) continue
      const path = resolve(w.path, base, home)
      plan.targets.push(path)
      if (marker) plan.inline.push({ path, content: bodies[Number(marker[1])] ?? '', append: w.append })
    }
    if (echo && langOf(echo[6] ?? '')) {
      const flags = echo[2] ?? ''
      const raw = tokenize(echo[3] ?? '').join(' ')
      const text = echo[1] === 'printf' || /e/.test(flags) ? unescape(raw) : raw
      const content = echo[1] === 'echo' && !/n/.test(flags) ? `${text}\n` : text
      plan.inline.push({ path: resolve(echo[6] ?? '', base, home), content, append: echo[4] === '>>' })
    }
    const inPlace = IN_PLACE.has(name) && args.some(a => /^-[a-zA-Z]*i/.test(a) || a.startsWith('--in-place'))
    if (inPlace || PS_WRITERS.has(name))
      for (const a of args) if (!a.startsWith('-') && langOf(a)) plan.targets.push(resolve(a, base, home))
    if (COPIERS.has(name)) {
      const positional = args.filter(a => !a.startsWith('-'))
      const last = positional[positional.length - 1]
      if (positional.length > 1 && last && langOf(last)) plan.targets.push(resolve(last, base, home))
    }
  }
  plan.targets = [...new Set(plan.targets)]
  return plan
}

export function parseStatus(output: string): string[] {
  const parts = output.split('\0')
  const paths: string[] = []
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i] ?? ''
    if (part.length < 4) continue
    paths.push(part.slice(3))
    if (/[RC]/.test(part.slice(0, 2))) i++
  }
  return paths.filter(p => langOf(p) !== undefined)
}

type Snapshot = { root: string; files: Map<string, string> }
const MAX_FILES = 500

async function dirty($: EngineInterface, root: string): Promise<string[]> {
  const r = await $.process.run(['git', 'status', '--porcelain=v1', '-z', '--untracked-files=all'], { cwd: root })
  return r.exitCode === 0 ? parseStatus(r.stdout).slice(0, MAX_FILES) : []
}

async function takeSnapshot($: EngineInterface, dir: string): Promise<Snapshot | undefined> {
  const top = await $.process.run(['git', 'rev-parse', '--show-toplevel'], { cwd: dir }).catch(() => undefined)
  if (!top || top.exitCode !== 0) return undefined
  const root = top.stdout.trim()
  const files = new Map<string, string>()
  for (const path of await dirty($, root)) {
    const content = await $.fs.read(`${root}/${path}`).catch(() => undefined)
    if (content !== undefined) files.set(path, content)
  }
  return { root, files }
}

async function newComments($: EngineInterface, snapshot: Snapshot): Promise<string[]> {
  const findings: string[] = []
  for (const path of await dirty($, snapshot.root)) {
    const lang = langOf(path)
    const after = await $.fs.read(`${snapshot.root}/${path}`).catch(() => undefined)
    if (!lang || after === undefined) continue
    let before = snapshot.files.get(path)
    if (before === undefined) {
      const head = await $.process.run(['git', 'show', `HEAD:${path}`], { cwd: snapshot.root }).catch(() => undefined)
      before = head && head.exitCode === 0 ? head.stdout : ''
    }
    const added = addedComments(before, after, lang)
    if (added.length) findings.push(`${path}: ${summary(added)}`)
  }
  return findings
}

const outputOf = (r: unknown) => {
  const x = r as { result?: { stdout?: unknown; stderr?: unknown }; text?: unknown }
  const out = [x.result?.stdout, x.result?.stderr].filter((s): s is string => typeof s === 'string' && s !== '').join('\n')
  return out || (typeof x.text === 'string' ? x.text : '')
}

const pending = new Map<string, Snapshot>()

export const register: Register = on => {
  on('tool.call', { tool: 'Write' }, async ($, e, next) => {
    const lang = langOf(e.file_path)
    if (!lang) return next(e)
    const added = addedComments(await orEmpty($.fs.read(e.file_path)), e.content, lang)
    return added.length ? { deny: deny(e.file_path, added) } : next(e)
  }).catch(($, e, next) => (next.called ? next(e) : { deny: FAILED }))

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
  }).catch(($, e, next) => (next.called ? next(e) : { deny: FAILED }))

  on('tool.call', { tool: 'NotebookEdit' }, ($, e, next) => {
    if (e.cell_type === 'markdown' || e.edit_mode === 'delete') return next(e)
    const added = addedComments('', e.new_source ?? '', 'py')
    return added.length ? { deny: deny(e.notebook_path, added) } : next(e)
  }).catch(($, e, next) => (next.called ? next(e) : { deny: FAILED }))

  on('tool.call', { tool: ['Bash', 'PowerShell', 'Monitor'] }, async ($, e, next) => {
    const command = e.command ?? ''
    if (!MAY_WRITE.test(command)) return next(e)
    const plan = planShell(command, await $.session.cwd(), (await $.env.get('HOME')) ?? '')
    for (const w of plan.inline) {
      const lang = langOf(w.path)
      if (!lang) continue
      const before = await orEmpty($.fs.read(w.path))
      const added = addedComments(before, w.append ? before + w.content : w.content, lang)
      if (added.length) return { deny: deny(w.path, added) }
    }
    if (!plan.targets.length && plan.agy === undefined) return next(e)

    const before = new Map<string, string>()
    for (const t of plan.targets) before.set(t, await orEmpty($.fs.read(t)))
    const snapshot = plan.agy === undefined ? undefined : await takeSnapshot($, plan.agy)
    const r = await next(e)
    const findings: string[] = []
    for (const t of plan.targets) {
      const lang = langOf(t)
      const after = await $.fs.read(t).catch(() => undefined)
      if (!lang || after === undefined) continue
      const added = addedComments(before.get(t) ?? '', after, lang)
      if (added.length) findings.push(`${t}: ${summary(added)}`)
    }
    if (snapshot) {
      const background =
        (e as { run_in_background?: boolean }).run_in_background === true ||
        Boolean((r.result as { backgroundTaskId?: string } | undefined)?.backgroundTaskId)
      if (!background) findings.push(...(await newComments($, snapshot)))
      else if (e.agentId) pending.set(e.agentId, snapshot)
    }
    return findings.length ? { deny: leftBehind(findings, outputOf(r)) } : r
  }).catch(($, e, next) => (next.called ? { deny: FAILED_AFTER } : { deny: FAILED }))

  on('agent.report', async ($, e, next) => {
    const snapshot = pending.get(e.agentId)
    if (!snapshot) return next(e)
    pending.delete(e.agentId)
    const r = await next(e)
    if (r.consumed !== undefined) return r
    const findings = await newComments($, snapshot)
    return findings.length ? { text: `${geminiNotice(findings)}\n\n${r.text}` } : r
  }).catch(($, e, next) => next(e))
}
