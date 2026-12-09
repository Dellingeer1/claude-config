import type { Register } from 'claude-code'

const GITHUB_VARS = String.raw`(?:GH_TOKEN|GITHUB_TOKEN|GH_ENTERPRISE_TOKEN|GITHUB_PAT)`
const SECRET_NAME = String.raw`[A-Z0-9_]*(?:TOKEN|SECRET|PASSWORD|PASSWD|_PASS|API_?KEY|_KEY|PRIVATE_?KEY|ACCESS_?KEY|CREDENTIALS?|DATABASE_URL|DB_URL|_URI|_DSN|CONNECTION_STRING|CONN_?STR)[A-Z0-9_]*`
const SECRET_REF = new RegExp(String.raw`(?:\$\{?|\$env:|%)${SECRET_NAME}\b`)
const SECRET_IN_CODE = new RegExp(
  String.raw`(?:process\.env\.|process\.env\[['"]|os\.environ\[['"]|os\.environ\.get\(\s*['"]|os\.getenv\(\s*['"]|ENV\[['"]|ENV\.fetch\(\s*['"]|Deno\.env\.get\(\s*['"]|getenv\(\s*['"]|GetEnvironmentVariable\(\s*['"])${SECRET_NAME}\b`,
)
const CODE_PRINTER = /\b(?:console\.\w+|print|println!?|printf|puts|pp|System\.out\.\w+|fmt\.\w+|Write-\w+|echo)\b/
const WHOLE_ENV =
  /process\.env(?![.[\w])|os\.environ(?!\[|\.get\b|\.setdefault\b|\w)|\bENV\.(?:to_h|to_a|each|inspect|keys|map)\b|\b(?:p|puts|pp)\s+ENV\b|Deno\.env\.toObject\b|GetEnvironmentVariables\(/

const TOKEN_LITERAL =
  /\b(?:gh[pousr]_[A-Za-z0-9]{8,}|github_pat_[A-Za-z0-9_]{20,}|glpat-[A-Za-z0-9_-]{20,}|AKIA[0-9A-Z]{16}|ASIA[0-9A-Z]{16}|sk-(?:ant-|proj-)?[A-Za-z0-9_-]{20,}|xox[abprs]-[A-Za-z0-9-]{10,}|AIza[0-9A-Za-z_-]{35}|npm_[A-Za-z0-9]{36})\b|-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g
const URI_PASSWORD = /\b([a-z][a-z0-9+.-]*:\/{2}[^\s:/@'"]+:)([^\s@/'"]+)(@)/gi
const DOTENV_LINE = new RegExp(
  String.raw`^((?:[^\s:=]+[:-](?:\d+[:-])?|\s*\d+\s+)?\s*(?:export\s+|set\s+|\$env:)?${SECRET_NAME}\s*=\s*['"]?)([^\s'"]+)`,
  'gm',
)
const JSON_SECRET =
  /(["'][\w-]*(?:password|passwd|secret|token|api[_-]?key|apikey|private[_-]?key|access[_-]?key|connection[_-]?string)[\w-]*["']\s*:\s*["'])([^"']{4,})(["'])/gi
const PLACEHOLDER = /^(?:\$|<|\[|\{|%|process\.|os\.|env\.|xxx|your|changeme|change_me|example|placeholder|dummy|fake|redacted|\*+$|\.\.\.|null$|none$|undefined$|true$|false$)/i
const HIDDEN = '[oculto por credentials-guard]'

const ALLOWED_ENV_SUFFIX = new Set(['example', 'sample', 'template', 'dist', 'defaults', 'schema'])
const SECRET_BASENAMES = new Set([
  '.git-credentials', '.netrc', '_netrc', '.pgpass', '.npmrc', '.pypirc', '.dockercfg', '.my.cnf', '.s3cfg',
  '.htpasswd', '.vault-token', 'credentials.json', 'client_secret.json', 'token.json', 'secrets.json',
  'secrets.yaml', 'secrets.yml', 'secrets.toml',
])

export function isSecretFile(path: string): boolean {
  const norm = path.replace(/\\/g, '/').toLowerCase()
  const base = norm.slice(norm.lastIndexOf('/') + 1)
  const env = /^\.env(?:\.([\w.-]+))?$/.exec(base)
  if (env) return !env[1] || !ALLOWED_ENV_SUFFIX.has(env[1])
  if (SECRET_BASENAMES.has(base)) return true
  if (/^id_(?:rsa|dsa|ecdsa|ed25519)(?:_sk)?$/.test(base)) return true
  if (/\.(?:pem|key|p12|pfx|jks|keystore|ppk|kdbx)$/.test(base)) return true
  if (/^(?:client_secret|service[-_]?account)[\w.-]*\.json$/.test(base)) return true
  if (/(?:^|\/)\.ssh\/(?!.*\.pub$|known_hosts|config$|authorized_keys)[^/]+$/.test(norm)) return true
  if (/(?:^|\/)\.aws\/credentials$|(?:^|\/)\.docker\/config\.json$|(?:^|\/)\.kube\/config$|(?:^|\/)\.config\/gh\/hosts\.yml$/.test(norm)) return true
  if (/(?:^|\/)library\/keychains[/]/.test(norm) || /^\/proc\/[^/]+\/environ$/.test(norm)) return true
  return false
}

type Segment = { tokens: string[]; text: string }

export function segments(command: string): Segment[] {
  const source = command.replace(/(<<-?\s*(['"]?)(\w+)\2[^\n]*)\n[\s\S]*?\n\s*\3(?=\s|\)|$)/g, '$1')
  const result: Segment[] = []
  let tokens: string[] = []
  let token = ''
  let has = false
  let text = ''
  let quote: string | null = null
  const endToken = () => {
    if (has) tokens.push(token)
    token = ''
    has = false
  }
  const endSegment = () => {
    endToken()
    if (tokens.length) result.push({ tokens, text: text.trim() })
    tokens = []
    text = ''
  }
  for (let i = 0; i < source.length; i++) {
    const c = source.charAt(i)
    if (quote) {
      text += c
      if (c === quote) quote = null
      else if (c === '\\' && quote === '"' && i + 1 < source.length) {
        token += source.charAt(++i)
        text += source.charAt(i)
      } else token += c
      continue
    }
    if (c === '"' || c === "'") {
      quote = c
      has = true
      text += c
    } else if (c === '\\' && i + 1 < source.length) {
      token += source.charAt(++i)
      has = true
      text += c + source.charAt(i)
    } else if (c === '<' || c === '>' || (c === '&' && source.charAt(i + 1) === '>')) {
      if (/^\d+$/.test(token)) {
        token = ''
        has = false
      } else endToken()
      let op = c
      while (i + 1 < source.length && '<>&|'.includes(source.charAt(i + 1))) op += source.charAt(++i)
      tokens.push(op)
      text += ` ${op} `
    } else if (';&|()\n`'.includes(c)) {
      endSegment()
    } else if (c === ' ' || c === '\t' || c === '\r') {
      endToken()
      text += c
    } else {
      token += c
      has = true
      text += c
    }
  }
  endSegment()
  return result
}

const WRAPPERS = new Set(['sudo', 'doas', 'env', 'command', 'exec', 'nohup', 'time', 'nice', 'xargs', 'caffeinate'])
const isOperator = (t: string) => /^[<>&|]+$/.test(t)
const isAssignment = (t: string) => /^[A-Za-z_][A-Za-z0-9_]*=/.test(t)

function program(tokens: string[]): [string, number] {
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i] ?? ''
    if (isAssignment(t)) continue
    const name = (t.split(/[\\/]/).pop() ?? '').toLowerCase().replace(/\.exe$/, '')
    const rest = tokens.slice(i + 1).filter(x => !x.startsWith('-') && !isAssignment(x) && !isOperator(x))
    if (WRAPPERS.has(name) && rest.length) continue
    if (t.startsWith('-') && i > 0) continue
    return [name, i]
  }
  return ['', tokens.length]
}

const SAFE_WITH_SECRETS = new Set([
  'echo', 'printf', 'touch', 'rm', 'ls', 'test', '[', '[[', 'chmod', 'chown', 'mkdir', 'stat', 'file', 'wc',
  'realpath', 'basename', 'dirname', 'readlink', 'trash', 'source', '.', 'dotenv', 'env-cmd', 'new-item',
  'remove-item', 'test-path',
])
const COPIERS = new Set(['cp', 'mv', 'rsync', 'scp', 'install', 'copy-item', 'move-item', 'ditto'])
const GIT_SAFE = new Set(['check-ignore', 'ls-files', 'rm', 'status', 'commit', 'mv', 'restore', 'checkout'])

function gitSubcommand(args: string[]): string {
  for (let i = 0; i < args.length; i++) {
    const a = args[i] ?? ''
    if (a === '-C' || a === '-c') i++
    else if (!a.startsWith('-')) return a
  }
  return ''
}

function candidates(token: string): string[] {
  const out = [token]
  if (token.includes('=')) out.push(token.slice(token.indexOf('=') + 1))
  if (token.startsWith('@')) out.push(token.slice(1))
  const ref = /^[\w.~/@-]+:([^/\\].*)$/.exec(token)
  if (ref?.[1]) out.push(ref[1])
  return out
}

function secretFileUse(segment: Segment): string | undefined {
  const [name, index] = program(segment.tokens)
  const args = segment.tokens.slice(index + 1)
  const positional = args.filter((a, i) => !a.startsWith('-') && !isOperator(a) && !isOperator(args[i - 1] ?? ''))
  for (let i = 0; i < args.length; i++) {
    const arg = args[i] ?? ''
    const prev = args[i - 1] ?? ''
    const secret = candidates(arg).find(isSecretFile)
    if (!secret) continue
    if (/^(?:>|>>|&>|&>>|>\||>&)$/.test(prev)) continue
    if (prev === '--env-file' || /^--env-file=/.test(arg)) continue
    if (prev === '<' || prev === '<<<') return `lee el archivo de secretos ${secret}`
    if (SAFE_WITH_SECRETS.has(name)) continue
    if (COPIERS.has(name)) {
      if (arg === positional[positional.length - 1] && positional.length > 1) continue
      return `copia el archivo de secretos ${secret}`
    }
    if (name === 'git') {
      const sub = gitSubcommand(args)
      if (sub === 'add') return `agrega el archivo de secretos ${secret} al repositorio`
      if (GIT_SAFE.has(sub)) continue
    }
    return `lee el archivo de secretos ${secret}`
  }
  return undefined
}

function envDump(segment: Segment): string | undefined {
  const [name, index] = program(segment.tokens)
  const args = segment.tokens.slice(index + 1).filter(a => !isOperator(a))
  const onlyFlags = args.every(a => a.startsWith('-'))
  if ((name === 'env' || name === 'printenv') && onlyFlags) return 'imprime todas las variables de entorno'
  if (name === 'export' && args.every(a => a === '-p')) return 'imprime todas las variables de entorno'
  if (name === 'set' && !args.length) return 'imprime todas las variables de entorno'
  if ((name === 'declare' || name === 'typeset') && onlyFlags) return 'imprime todas las variables de entorno'
  return undefined
}

const PRINTERS = new Set(['echo', 'printf', 'print', 'write-output', 'write-host', 'write-information', 'out-host', 'say'])
const SECRET_NAME_ONLY = new RegExp(`^${SECRET_NAME}$`)

function secretPrinted(segment: Segment): string | undefined {
  const [name] = program(segment.tokens)
  if ((PRINTERS.has(name) || segment.tokens.includes('<<<')) && SECRET_REF.test(segment.text))
    return 'imprime una variable con un secreto'
  if (name === 'printenv' && segment.tokens.some(t => SECRET_NAME_ONLY.test(t))) return 'imprime una variable con un secreto'
  return undefined
}

const PATTERNS: [RegExp, string][] = [
  [/credential-(?:osxkeychain|manager(?:-core)?|store|cache|wincred|libsecret)\s+get\b/i, 'pide un secreto a un administrador de credenciales de git'],
  [/\bgit\s+credential\s+fill\b/i, 'pide un secreto a git credential'],
  [/\bsecurity\s+find-(?:internet|generic)-password\b[^|;&\n]*\s-[a-z]*[wg]/i, 'muestra una contraseña del Llavero'],
  [/\bsecurity\s+dump-keychain\b/i, 'vuelca el Llavero'],
  [/\b(?:gh|glab)\s+auth\s+token\b/i, 'imprime el token de gh o glab'],
  [/\b(?:gh|glab)\s+auth\s+status\b[^|;&\n]*\s(?:--show-token\b|-[a-zA-Z]*t[a-zA-Z]*\b)/i, 'imprime el token de gh o glab'],
  [new RegExp(String.raw`\$\{?${GITHUB_VARS}\b|\$env:${GITHUB_VARS}\b|%${GITHUB_VARS}%`, 'i'), 'usa una variable con un token de GitHub'],
  [new RegExp(String.raw`GetEnvironmentVariable\(\s*['"]${GITHUB_VARS}`, 'i'), 'lee una variable con un token de GitHub'],
  [/\bprintenv\s+(?:GH_|GITHUB_)/i, 'imprime una variable con un secreto'],
  [/\bGet-StoredCredential\b/i, 'lee una credencial guardada de Windows'],
  [/\b(?:Get-ChildItem|gci|dir|ls|Get-Item)\s+env:/i, 'imprime todas las variables de entorno'],
  [/\/proc\/[^/\s]+\/environ\b/, 'lee las variables de entorno de un proceso'],
  [/\bps\s+(?:-\w*E\w*|[a-zA-Z]*e[a-zA-Z]*)(?=\s|$)/, 'muestra las variables de entorno de los procesos'],
  [WHOLE_ENV, 'lee todas las variables de entorno desde código'],
]

const hasPassword = (text: string) =>
  [...text.matchAll(URI_PASSWORD)].some(m => !PLACEHOLDER.test(m[2] ?? '') && !/^(?:pass(?:word)?|pwd|clave|contraseña)$/i.test(m[2] ?? ''))

export function checkCommand(command: string): string | undefined {
  for (const [pattern, why] of PATTERNS) if (pattern.test(command)) return why
  if (new RegExp(TOKEN_LITERAL.source).test(command)) return 'contiene un token o una clave privada'
  if (hasPassword(command)) return 'contiene una cadena de conexión con contraseña'
  if (SECRET_IN_CODE.test(command) && CODE_PRINTER.test(command)) return 'imprime una variable con un secreto desde código'
  for (const segment of segments(command)) {
    const why = envDump(segment) ?? secretPrinted(segment) ?? secretFileUse(segment)
    if (why) return why
  }
  return undefined
}

export function redact(text: string): string {
  return text
    .replace(TOKEN_LITERAL, HIDDEN)
    .replace(DOTENV_LINE, (all, head: string, value: string) => (value.length < 4 || PLACEHOLDER.test(value) ? all : `${head}${HIDDEN}`))
    .replace(JSON_SECRET, (all, head: string, value: string, end: string) => (PLACEHOLDER.test(value) ? all : `${head}${HIDDEN}${end}`))
    .replace(URI_PASSWORD, (all, head: string, password: string, at: string) => (PLACEHOLDER.test(password) ? all : `${head}${HIDDEN}${at}`))
}

const deny = (why: string) =>
  `credentials-guard: comando bloqueado porque ${why}.\n\n` +
  'Está prohibido leer, imprimir o copiar credenciales (tokens, contraseñas, claves, cadenas de conexión, archivos .env). ' +
  'Usa las variables sin imprimirlas (por ejemplo "$DATABASE_URL" como argumento), deja que git use su administrador de ' +
  'credenciales, o pide al usuario que lo haga él.'

const readDeny = (path: string) =>
  `credentials-guard: ${path} guarda credenciales y no se puede leer. Si necesitas saber qué variables define, ` +
  'lee el .env.example del proyecto o pregúntale al usuario.'

export const register: Register = on => {
  on('tool.call', { tool: ['Bash', 'PowerShell', 'Monitor'] }, async ($, e, next) => {
    const why = checkCommand(e.command ?? '')
    if (why) return { deny: deny(why) }
    const r = await next(e)
    if (e.tool === 'Monitor' || r.deny !== undefined) return r
    if (r.isError) {
      const text = r.text ?? ''
      const clean = redact(text)
      return clean === text ? r : { deny: `credentials-guard: la salida traía credenciales y se ocultaron:\n${clean}` }
    }
    if (!r.result || typeof r.result !== 'object') return r
    const original = r.result as Record<string, unknown>
    let changed = false
    const result: Record<string, unknown> = { ...original }
    for (const [key, value] of Object.entries(original)) {
      if (typeof value !== 'string') continue
      const clean = redact(value)
      if (clean !== value) {
        result[key] = clean
        changed = true
      }
    }
    return changed ? { result: result as never } : r
  }).catch(($, e, next) =>
    next.called
      ? { deny: 'credentials-guard: no se pudo revisar si la salida traía credenciales y se ocultó por seguridad.' }
      : { deny: 'credentials-guard: la validación falló; no se ejecutó el comando.' },
  )

  on('tool.call', { tool: 'Read' }, ($, e, next) =>
    isSecretFile(e.file_path) ? { deny: readDeny(e.file_path) } : next(e),
  ).catch(($, e, next) => (next.called ? next(e) : { deny: 'credentials-guard: la validación falló; no se leyó el archivo.' }))

  on('tool.call', ($, e, next) => {
    if (String(e.tool) !== 'Grep') return next(e)
    const input = e as unknown as Record<string, unknown>
    const targets = [input.path, input.glob].filter((v): v is string => typeof v === 'string')
    const secret = targets.find(isSecretFile)
    return secret ? { deny: readDeny(secret) } : next(e)
  }).catch(($, e, next) => (next.called ? next(e) : { deny: 'credentials-guard: la validación falló; no se ejecutó la búsqueda.' }))
}
