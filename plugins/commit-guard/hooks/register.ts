import type { Register } from 'claude-code'

const TYPES = 'feat|fix|refactor|perf|docs|test|build|ci|chore|style|revert'
const TITLE = new RegExp(`^(${TYPES})(?:\\([^()\\s]+\\))?!?: \\S`)
const AI_ATTRIBUTION =
  /generated (?:with|by)|🤖|noreply@anthropic\.com|\b(?:assisted|written|created|made) (?:with|by) (?:claude|anthropic|copilot|chatgpt|gpt|openai|gemini|codex|cursor|an? ai|una? ia)\b/i

// `git [opciones globales] commit`, con las opciones globales capturadas
const GIT_COMMIT =
  /\bgit(?:\.exe)?((?:\s+(?:-[cC]\s+(?:"[^"]*"|'[^']*'|\S+)|--?[\w-]+(?:=\S+)?))*)\s+commit\b/g
const HISTORY_REWRITE =
  /\bgit(?:\.exe)?\b[^\n;&|]*?\s(?:filter-branch|filter-repo)\b|\bgit(?:\.exe)?\b[^\n;&|]*?\spush\b[^\n;&|]*?\s(?:-f\b|--force\b|--force-with-lease\b|\+)/

const fail = (why: string) =>
  `commit-guard: commit rechazado. ${why}\n\nFormato obligatorio del título:\n` +
  '<tipo>(<alcance opcional>): <descripción>\n\n' +
  'Si hay cuerpo, va separado del título por una línea en blanco y su contenido es libre.\n' +
  `Tipos: ${TYPES.split('|').join(', ')}.`

/** El mensaje del commit tal como git lo armaría, o undefined si no viene en el comando. */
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

/** Lista de problemas del mensaje; vacía si cumple las reglas. */
export function checkMessage(raw: string): string[] {
  const problems: string[] = []
  const lines = raw.replace(/\r\n/g, '\n').replace(/\s+$/, '').split('\n')
  if (!TITLE.test(lines[0] ?? '')) problems.push(`El título "${lines[0] ?? ''}" no sigue <tipo>(<alcance opcional>): <descripción>.`)
  if (lines.length > 1 && lines[1] !== '') problems.push('Falta la línea en blanco después del título.')
  if (lines.some(l => /^co-authored-by:/i.test(l))) problems.push('No agregues tráiler Co-authored-by: el autor ya queda registrado en el commit.')
  if (AI_ATTRIBUTION.test(raw)) problems.push('El mensaje no puede atribuir el commit a Claude, Anthropic ni a una IA.')
  return problems
}

/** Quita mensajes y textos citados para revisar solo las opciones del comando. */
const optionsOnly = (command: string) =>
  command
    .replace(/<<-?\s*(['"]?)(\w+)\1[^\n]*\n[\s\S]*?\n\t*\2(?=\s|\)|$)/g, ' ')
    .replace(/@(['"])\r?\n[\s\S]*?\r?\n\1@/g, ' ')
    .replace(/"(?:[^"\\`]|[\\`].)*"|'[^']*'/g, ' ')

export const register: Register = on => {
  on('tool.call', { tool: ['Bash', 'PowerShell'] }, async ($, e, next) => {
    const command = e.command
    const flags = optionsOnly(command)
    if (HISTORY_REWRITE.test(flags))
      return { deny: 'commit-guard: reescribir el historial remoto (push --force, filter-branch, filter-repo) requiere autorización explícita; entrega el comando al usuario para que lo ejecute él mismo. Corregir commits locales con --amend o rebase sí está permitido.' }

    // Se cuentan sobre el comando sin textos citados, para no confundir "git commit" dentro del mensaje
    const commits = [...flags.matchAll(GIT_COMMIT)]
    if (!commits.length) return next(e)
    if (commits.length > 1) return { deny: fail('Haz un solo git commit por comando.') }

    const after = flags.slice(flags.search(/\bcommit\b/))
    const segment = after.split(/&&|\|\||[;|\n]/)[0] ?? ''
    if (/--no-verify\b|\s-[a-zA-Z]*n[a-zA-Z]*\b/.test(segment))
      return { deny: fail('No se permite --no-verify (-n) para saltar validaciones.') }
    if (/--author\b/.test(segment) || /GIT_(AUTHOR|COMMITTER)_/.test(command))
      return { deny: fail('No cambies el autor: el commit usa la identidad que git tiene configurada en el equipo o en el repositorio.') }
    if (/--amend\b/.test(segment) && /--no-edit\b/.test(segment)) return next(e)

    let { message, file } = extractMessage(command)
    if (file !== undefined) {
      try { message = await $.fs.read(file) } catch {
        return { deny: fail(`No se pudo leer el archivo de mensaje "${file}"; usa -m con heredoc o here-string.`) }
      }
    }
    if (message === undefined)
      return { deny: fail('El commit necesita un mensaje explícito (-m, heredoc, here-string o -F archivo).') }
    const problems = checkMessage(message)
    if (problems.length) return { deny: fail(problems.map(p => `- ${p}`).join('\n')) }

    $.ui.status('commit-guard: commit validado')
    return next(e)
  }).catch(($, e, next) =>
    next.called ? next(e) : { deny: 'commit-guard: la validación falló; no se ejecutó el comando.' },
  )
}
