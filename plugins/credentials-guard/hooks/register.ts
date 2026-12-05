import type { Register } from 'claude-code'

const TOKEN_VARS = '(?:GH_TOKEN|GITHUB_TOKEN|GH_ENTERPRISE_TOKEN|GITHUB_PAT)'

const CREDENTIAL_PATTERNS: [RegExp, string][] = [
  [/credential-(?:osxkeychain|manager(?:-core)?|store|cache|wincred)\s+get\b/i, 'pide un secreto a un administrador de credenciales de git'],
  [/\bgit\s+credential\s+fill\b/i, 'pide un secreto a git credential'],
  [/\bsecurity\s+find-(?:internet|generic)-password\b[^|;&\n]*\s-[a-z]*[wg]/i, 'muestra una contraseña del Llavero'],
  [/\bsecurity\s+dump-keychain\b/i, 'vuelca el Llavero'],
  [/\.git-credentials\b/i, 'toca el archivo .git-credentials'],
  [/\b(?:gh|glab)\s+auth\s+token\b/i, 'imprime el token de gh o glab'],
  [new RegExp(`\\$\\{?${TOKEN_VARS}\\b|\\$env:${TOKEN_VARS}\\b`, 'i'), 'lee una variable con un token'],
  [new RegExp(`GetEnvironmentVariable\\(\\s*['"]${TOKEN_VARS}`, 'i'), 'lee una variable con un token'],
  [/\bprintenv\s+(?:GH_|GITHUB_)/i, 'imprime una variable con un token'],
  [/(?:^|[;&|(\n]\s*)(?:printenv|env)\s*(?:$|[;&|)\n])/, 'imprime todas las variables de entorno'],
  [/\b(?:Get-ChildItem|gci|dir|ls)\s+env:/i, 'imprime todas las variables de entorno'],
  [/\bGet-StoredCredential\b/i, 'lee una credencial guardada de Windows'],
  [/\b(?:ghp_|gho_|ghu_|ghs_|ghr_|github_pat_)[A-Za-z0-9_]{8,}/, 'contiene un token de GitHub'],
]

const deny = (why: string) =>
  `credentials-guard: comando bloqueado porque ${why}.\n\n` +
  'Está prohibido leer o mostrar credenciales. Para autenticar, deja que git use el administrador ' +
  'de credenciales sin imprimir el secreto, o pide al usuario que lo haga él.'

export function checkCommand(command: string): string | undefined {
  for (const [pattern, why] of CREDENTIAL_PATTERNS) if (pattern.test(command)) return why
  return undefined
}

export const register: Register = on => {
  on('tool.call', { tool: ['Bash', 'PowerShell'] }, ($, e, next) => {
    const why = checkCommand(e.command)
    return why ? { deny: deny(why) } : next(e)
  }).catch(($, e, next) =>
    next.called ? next(e) : { deny: 'credentials-guard: la validación falló; no se ejecutó el comando.' },
  )

  on('tool.call', { tool: 'Read' }, ($, e, next) =>
    /\.git-credentials$/i.test(e.file_path) ? { deny: deny('lee el archivo .git-credentials') } : next(e),
  )
}
