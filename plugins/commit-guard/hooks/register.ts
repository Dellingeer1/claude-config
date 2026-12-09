import type { Register } from 'claude-code'

const TYPES = ['feat', 'fix', 'refactor', 'perf', 'docs', 'test', 'build', 'ci', 'chore', 'style', 'revert']
const TITLE = new RegExp(`^(?:${TYPES.join('|')})(?:\\([a-z0-9][a-z0-9._/-]*\\))?!?: (.*)$`)
const MAX_TITLE = 72
const MAX_BODY_LINE = 100
const EXAMPLE = 'feat: show MCP Apps of tools called from Code Mode'
const URL = /https?:\/{2}/

const AI =
  String.raw`(?:claude(?:\s+code)?|anthropic|copilot|chat\s?gpt|gpt[-\s]?\d[\w.]*|openai|gemini|codex|cursor|antigravity|agy|llms?|an?\s+ai|ai|una?\s+ia|ia|(?:la\s+)?inteligencia\s+artificial|artificial\s+intelligence)\b`

const ATTRIBUTION = [
  /🤖|noreply@anthropic\.com|claude\.com\/claude-code|claude\.ai\/code/i,
  new RegExp(String.raw`\b(?:generated|written|created|made|authored|produced|assisted|built|coded|drafted|powered)\s+(?:with|by|using|via|through)\s+(?:the\s+)?(?:help\s+of\s+)?${AI}`, 'i'),
  new RegExp(String.raw`\bwith\s+(?:the\s+)?(?:help|assistance)\s+(?:of|from)\s+${AI}`, 'i'),
  new RegExp(String.raw`\b${AI}[-\s](?:generated|assisted|authored|written)\b`, 'i'),
  new RegExp(String.raw`\b(?:generad|escrit|cread|hech|producid|asistid|realizad|elaborad|desarrollad|programad|redactad|implementad)[oa]s?\s+(?:con|por|usando|mediante|v[ií]a|gracias\s+a)\s+(?:la\s+)?(?:ayuda\s+de\s+)?${AI}`, 'i'),
  new RegExp(String.raw`\bcon\s+(?:la\s+)?(?:ayuda|asistencia)\s+de\s+${AI}`, 'i'),
  new RegExp(String.raw`\b${AI}\s+(?:gener[óo]|escribi[óo]|hizo|cre[óo]|program[óo]|implement[óo])\b`, 'i'),
  new RegExp(String.raw`^(?:assisted|generated|created|written|helped|made|reviewed|signed-off|tested|suggested)-by:.*${AI}`, 'im'),
]

const VAGUE = new Set([
  'wip', 'tmp', 'temp', 'misc', 'varios', 'varias', 'cosas', 'stuff', 'things', 'general', 'generales',
  'fix', 'fixes', 'bug', 'bugs', 'error', 'errores', 'issue', 'issues', 'problema', 'problemas',
  'update', 'updates', 'change', 'changes', 'cambio', 'cambios', 'cambia', 'actualiza', 'actualización',
  'arregla', 'arreglo', 'arreglos', 'corrige', 'corrección', 'correcciones', 'ajusta', 'ajuste', 'ajustes',
  'modifica', 'modificación', 'modificaciones', 'mejora', 'mejoras', 'improve', 'improvements', 'tweak',
  'tweaks', 'retoques', 'cleanup', 'limpieza', 'refactor', 'code', 'código', 'files', 'archivos', 'minor',
  'menor', 'menores', 'small', 'pequeños', 'pequeñas', 'some', 'algunos', 'algunas', 'more', 'más', 'new',
  'nuevo', 'nueva', 'final', 'commit', 'test', 'tests', 'prueba', 'pruebas', 'de', 'del', 'la', 'el', 'los',
  'las', 'y', 'e', 'en', 'un', 'una', 'unos', 'unas', 'al', 'con', 'para', 'por', 'the', 'a', 'an', 'and',
  'of', 'in', 'to', 'for', 'on', 'with',
])
const EN_EXCEPTIONS = new Set([
  'embed', 'need', 'feed', 'seed', 'speed', 'proceed', 'exceed', 'succeed', 'shred', 'breed', 'bleed', 'heed',
  'weed', 'shed', 'reseed', 'bring', 'string', 'spring', 'swing', 'sting', 'wring', 'cling', 'fling', 'sling',
  'thing',
])
const EN_NOT_IMPERATIVE = new Set([
  'adds', 'fixes', 'updates', 'removes', 'changes', 'creates', 'deletes', 'improves', 'implements', 'refactors',
  'renames', 'moves', 'bumps', 'uses', 'makes', 'allows', 'ensures', 'handles', 'prevents', 'supports',
  'replaces', 'cleans', 'upgrades', 'sets', 'shows', 'hides', 'enables', 'disables', 'avoids', 'introduces',
  'converts', 'extracts', 'simplifies', 'applies', 'adjusts', 'corrects', 'documents', 'merges', 'reverts',
  'drops', 'returns', 'writes', 'reads', 'runs', 'made', 'wrote', 'built', 'ran', 'broke', 'took', 'gave',
  'kept', 'got', 'began', 'brought', 'chose', 'did', 'found', 'forgot', 'hid', 'held', 'lost', 'sent',
  'spent', 'threw', 'undid', 'rewrote', 'rebuilt', 'reran',
])

const fail = (why: string) =>
  `commit-guard: commit rechazado.\n${why}\n\nFormato obligatorio:\n` +
  '<tipo>(<alcance opcional>): <descripción>\n\n<cuerpo opcional, separado del título por una línea en blanco>\n\n' +
  `- Tipos: ${TYPES.join(', ')}. Tipo y alcance en minúsculas.\n` +
  `- Descripción concreta, en imperativo o presente, en minúscula (salvo siglas), sin comillas ni punto final; título de máximo ${MAX_TITLE} caracteres y sin emojis.\n` +
  `- Líneas del cuerpo de máximo ${MAX_BODY_LINE} caracteres (salvo URLs).\n` +
  '- Sin Co-authored-by ni atribuciones a Claude, Anthropic u otra IA.\n' +
  `Ejemplo: ${EXAMPLE}`

const bare = (word: string) => word.toLowerCase().replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '')

function verbProblem(first: string): string | undefined {
  const w = bare(first)
  const english = EN_NOT_IMPERATIVE.has(w) || (/^[a-z]{2,}(?:ed|ing)$/.test(w) && !EN_EXCEPTIONS.has(w))
  const spanish = /^[a-zñáéíóú]{2,}(?:ado|ados|ido|idos|ando|iendo|yendo)$/.test(w) || /^[a-zñ]{2,}[éó]$/.test(w)
  if (english || spanish)
    return `Empieza la descripción con un verbo en imperativo o presente ("agrega", "corrige", "add", "fix"), no con "${first}".`
  return undefined
}

function checkDescription(description: string): string[] {
  const d = description.trim()
  if (!d || d !== description) return ['La descripción va justo después de ": " y no puede estar vacía.']
  const problems: string[] = []
  const words = d.split(/\s+/)
  const first = words[0] ?? ''
  if (/^["'`«“‘]/.test(d) && /["'`»”’]$/.test(d)) problems.push('No pongas la descripción entre comillas.')
  if (/[.;:,!?…]$/.test(d)) problems.push('La descripción no termina en punto ni en otro signo de puntuación.')
  if (/^\p{Lu}\p{Ll}/u.test(d))
    problems.push(`La descripción empieza en minúscula, salvo siglas como API o README: "${first}" → "${first.toLowerCase()}".`)
  if (words.length < 2) problems.push('La descripción es muy corta: di qué cambia y dónde.')
  else if (words.every(w => VAGUE.has(bare(w)))) problems.push(`La descripción "${d}" es genérica: di qué cambia concretamente.`)
  const verb = verbProblem(first)
  if (verb) problems.push(verb)
  return problems
}

function attributionProblems(text: string): string[] {
  const problems: string[] = []
  if (text.split('\n').some(l => /^co-authored-by:/i.test(l.trim())))
    problems.push('No agregues el tráiler Co-authored-by: el commit va solo a nombre del autor.')
  if (ATTRIBUTION.some(p => p.test(text))) problems.push('El mensaje no puede atribuir el commit a Claude, Anthropic ni a otra IA.')
  return problems
}

export function extractMessage(command: string): { message?: string; file?: string } {
  const heredoc = /<<-?\s*(['"]?)(\w+)\1[^\n]*\n([\s\S]*?)\n\t*\2(?=\s|\)|$)/.exec(command)
  if (heredoc) return { message: heredoc[3] }
  const hereString = /@(['"])\r?\n([\s\S]*?)\r?\n\1@/.exec(command)
  if (hereString) return { message: hereString[2] }
  const file = /(?:\s-F\s*|\s--file[=\s])("[^"]*"|'[^']*'|\S+)/.exec(command)
  if (file?.[1]) return { file: file[1].replace(/^["']|["']$/g, '') }
  const parts: string[] = []
  const m = /(?:\s-m\s*|\s--message[=\s])("((?:[^"\\`]|[\\`].)*)"|'([^']*)'|(\S+))/g
  for (let r = m.exec(command); r; r = m.exec(command)) {
    parts.push((r[2] ?? r[3] ?? r[4] ?? '').replace(/[\\`](["\\`$])/g, '$1').replace(/`n/g, '\n'))
  }
  return parts.length ? { message: parts.join('\n\n') } : {}
}

export function checkMessage(raw: string): string[] {
  const problems: string[] = []
  const text = raw.replace(/\r\n/g, '\n').replace(/\s+$/, '')
  const lines = text.split('\n')
  const title = lines[0] ?? ''
  const match = TITLE.exec(title)
  if (!match)
    problems.push(`El título "${title}" no sigue <tipo>(<alcance opcional>): <descripción>, con tipo y alcance en minúsculas y un espacio después de los dos puntos.`)
  else problems.push(...checkDescription(match[1] ?? ''))
  const length = [...title].length
  if (length > MAX_TITLE) problems.push(`El título tiene ${length} caracteres; el máximo es ${MAX_TITLE}.`)
  if (/\p{Extended_Pictographic}|:[a-z][a-z0-9_+-]*:/u.test(title)) problems.push('El título no lleva emojis ni códigos de emoji.')
  if (lines.length > 1 && lines[1] !== '') problems.push('Falta la línea en blanco después del título.')
  lines.slice(2).forEach((line, i) => {
    const n = [...line].length
    if (n > MAX_BODY_LINE && !URL.test(line))
      problems.push(`La línea ${i + 3} del cuerpo tiene ${n} caracteres; el máximo es ${MAX_BODY_LINE} (salvo URLs).`)
  })
  if (/\n\n\n/.test(text)) problems.push('No dejes más de una línea en blanco seguida.')
  problems.push(...attributionProblems(text))
  return problems
}

const GIT_COMMIT =
  /\bgit(?:\.exe)?((?:\s+(?:-[cC]\s+(?:"[^"]*"|'[^']*'|\S+)|--?[\w-]+(?:=\S+)?))*)\s+commit\b/g

const optionsOnly = (command: string) =>
  command
    .replace(/<<-?\s*(['"]?)(\w+)\1[^\n]*\n[\s\S]*?\n\t*\2(?=\s|\)|$)/g, ' ')
    .replace(/@(['"])\r?\n[\s\S]*?\r?\n\1@/g, ' ')
    .replace(/"(?:[^"\\`]|[\\`].)*"|'[^']*'/g, ' ')

const unquote = (value: string) => value.replace(/^(["'])([\s\S]*)\1$/, '$2')

export const register: Register = on => {
  on('tool.call', { tool: ['Bash', 'PowerShell', 'Monitor'] }, async ($, e, next) => {
    const command = e.command ?? ''
    const flags = optionsOnly(command)
    const commits = [...flags.matchAll(GIT_COMMIT)]
    const commit = commits[0]
    if (!commit) return next(e)
    if (commits.length > 1) return { deny: fail('- Haz un solo git commit por comando.') }

    const segment = flags.slice((commit.index ?? 0) + commit[0].length).split(/&&|\|\||[;|\n]/)[0] ?? ''
    if (/--no-verify\b|\s-[a-zA-Z]*n[a-zA-Z]*\b/.test(segment))
      return { deny: fail('- No se permite --no-verify (-n) para saltar validaciones.') }
    if (/--author\b/.test(segment) || /-c\s+user\.(?:name|email)\b/i.test(commit[1] ?? '') || /\bGIT_(?:AUTHOR|COMMITTER)_(?:NAME|EMAIL)\b/.test(command))
      return { deny: fail('- No cambies el autor: el commit usa la identidad que git tiene configurada.') }

    const trailers = [...command.matchAll(/--trailer(?:=|\s+)("(?:[^"\\]|\\.)*"|'[^']*'|\S+)/g)].map(t => unquote(t[1] ?? '')).join('\n')
    const reuses = /\s(?:--no-edit|-C|--reuse-message|-c|--reedit-message|--fixup|--squash)\b/.test(segment)
    const onlyAttribution = /\s(?:--fixup|--squash)\b/.test(segment)

    let { message, file } = extractMessage(command)
    if (file !== undefined) {
      try {
        message = await $.fs.read(file)
      } catch {
        return { deny: fail(`- No se pudo leer el archivo de mensaje "${file}"; usa -m con heredoc o here-string.`) }
      }
    }
    if (message === undefined && !reuses)
      return { deny: fail('- El commit necesita un mensaje explícito (-m, heredoc, here-string o -F archivo).') }

    const problems = [
      ...(message === undefined ? [] : onlyAttribution ? attributionProblems(message) : checkMessage(message)),
      ...(trailers ? attributionProblems(trailers) : []),
    ]
    if (problems.length) return { deny: fail([...new Set(problems)].map(p => `- ${p}`).join('\n')) }

    $.ui.status('commit-guard: commit validado')
    return next(e)
  }).catch(($, e, next) =>
    next.called ? next(e) : { deny: 'commit-guard: la validación falló; no se ejecutó el comando.' },
  )
}
