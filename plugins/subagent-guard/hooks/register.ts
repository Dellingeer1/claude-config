import type { Register } from 'claude-code'

const GIT = String.raw`(?:\S*/)?git(?:\.exe)?(?:\s+-[cC]\s+\S+|\s+--?[\w-]+(?:=\S+)?)*\s+`
const GH = String.raw`(?:\S*/)?gh(?:\.exe)?\s+`
const GH_READ =
  String.raw`(?:(?:pr|issue)\s+(?:view|list|diff|checks|status)|release\s+(?:view|list|download)|repo\s+(?:view|list|clone)|run\s+(?:view|list|watch|download)|workflow\s+(?:view|list)|label\s+list|gist\s+(?:view|list)|cache\s+list|search|status|auth\s+status|browse|api|help|version|--version|--help)\b`
const BRANCH_READ = String.raw`(?:-a|-r|-v|-vv|--all|--remotes|--list|-l|--show-current|--contains|--merged|--no-merged|--sort=\S+|--format=\S+)(?:\s|$)`

const RULES: [RegExp, string][] = [
  [/^(?:sudo|doas)\b/, 'usar sudo'],
  [
    new RegExp(`^${GIT}(?:commit|push|pull|merge|rebase|cherry-pick|revert|am|reset|clean|checkout|switch|restore|filter-branch|filter-repo|update-ref|replace|gc|prune)\\b`),
    'hacer commits ni push, ni cambiar el historial, las ramas o el árbol de trabajo de git',
  ],
  [new RegExp(`^${GIT}tag\\s+(?!-l\\b|--list\\b)\\S`), 'crear ni borrar tags'],
  [new RegExp(`^${GIT}branch\\s+(?!${BRANCH_READ})\\S`), 'crear, renombrar ni borrar ramas'],
  [new RegExp(`^${GIT}stash(?!\\s+(?:list|show)\\b)`), 'usar git stash'],
  [new RegExp(`^${GIT}worktree\\s+(?!list\\b)`), 'crear ni borrar worktrees'],
  [new RegExp(`^${GIT}notes\\s+(?!(?:show|list)\\b)`), 'escribir notas de git'],
  [new RegExp(`^${GIT}config\\s+(?!.*(?:--get|--list|-l\\b|--show-origin))\\S+\\s+\\S`), 'cambiar la configuración de git'],
  [new RegExp(`^${GH}(?!${GH_READ})`), 'hacer cambios en GitHub (PR, issues, releases, repositorios, workflows)'],
  [new RegExp(`^${GH}api\\b.*(?:\\s-X\\s*(?!GET\\b)\\w|\\s--method[=\\s]+(?!GET\\b)\\w|\\s-[fF]\\s|\\s--(?:field|raw-field|input)\\b)`, 'i'), 'hacer cambios en GitHub con gh api'],
  [/^(?:\S*\/)?(?:npm|pnpm|yarn|bun)\s+(?:install|i|ci|add|a|remove|rm|uninstall|un|update|up|upgrade|link|unlink|publish|dedupe|prune)\b/, 'instalar, quitar ni publicar paquetes'],
  [/^(?:\S*\/)?yarn\s*$/, 'instalar paquetes'],
  [/^(?:pip3?|python3?\s+-m\s+pip)\s+(?:install|uninstall|download)\b/, 'instalar paquetes'],
  [/^uv\s+(?:add|remove|sync|lock|pip\s+(?:install|uninstall|sync)|tool\s+(?:install|uninstall|upgrade)|python\s+install|publish)\b/, 'instalar paquetes'],
  [/^(?:poetry\s+(?:add|remove|install|update|lock|publish)|pipx\s+(?:install|uninstall|upgrade|inject)|conda\s+(?:install|remove|update|create))\b/, 'instalar paquetes'],
  [
    /^(?:brew\s+(?:install|reinstall|uninstall|remove|upgrade|update|tap|link|unlink)|gem\s+(?:install|uninstall|update|push)|bundle\s+(?:install|update|add)|cargo\s+(?:install|uninstall|add|remove|update|publish)|go\s+(?:install|get)|composer\s+(?:require|install|update|remove)|deno\s+(?:install|add|remove|uninstall|publish)|mix\s+(?:deps\.get|deps\.update|hex\.publish)|dotnet\s+(?:add\s+(?:\S+\s+)?package|tool\s+(?:install|update|uninstall)|nuget\s+push|workload\s+install))\b/,
    'instalar paquetes',
  ],
  [/^(?:apt|apt-get|yum|dnf|apk|pacman|zypper|port|snap|choco|winget|scoop)\b/, 'usar el gestor de paquetes del sistema'],
  [
    /^(?:twine\s+upload|docker\s+(?:push|login)|podman\s+push|vercel\b|netlify\s+deploy|firebase\s+deploy|fly(?:ctl)?\s+deploy|heroku\b|kubectl\s+(?:apply|create|delete|patch|replace|rollout|scale|set|edit|label|annotate|drain|cordon)|helm\s+(?:install|upgrade|uninstall|rollback|delete)|(?:terraform|tofu)\s+(?:apply|destroy|import|taint)|pulumi\s+(?:up|destroy|refresh)|cdk\s+(?:deploy|destroy)|sam\s+deploy|(?:serverless|sls)\s+(?:deploy|remove)|wrangler\s+(?:deploy|publish)|railway\s+up|eas\s+(?:submit|update)|fastlane\b|ansible-playbook\b|aws\s+s3\s+(?:cp|sync|rm|mv|mb|rb)\b)/,
    'desplegar ni publicar',
  ],
  [/^(?:gcloud|aws|az)\b.*\b(?:deploy|create|delete|update|put|apply)\b/, 'desplegar ni cambiar recursos en la nube'],
  [/^(?:\S*\/)?rm\s+(?:.*\s)?(?:-[a-z]*(?:r[a-z]*f|f[a-z]*r)[a-z]*|--recursive\s+--force|--force\s+--recursive|-r\s+-f|-f\s+-r)(?:\s|$)/i, 'borrar con rm -rf'],
]

const MCP_WRITE =
  /(?:^|_)(?:push|merge|publish|deploy|release)(?:_|$)|create_(?:pull_request|pr|release|commit|tag|branch|repository|repo|issue)|delete_(?:branch|repository|repo|release|tag|file)|(?:update|close|reopen)_(?:pull_request|pr|issue)|add_(?:issue|pull_request)_comment|create_or_update_file|push_files/i

const WRAPPERS = /^(?:(?:[A-Za-z_][A-Za-z0-9_]*=\S*|(?:env|command|exec|nohup|time|nice|caffeinate|xargs)(?:\s+-\S+)*)\s+)+/

export function segments(command: string): string[] {
  return command
    .replace(/<<-?\s*(['"]?)(\w+)\1[^\n]*\n[\s\S]*?\n\t*\2(?=\s|\)|$)/g, ' ')
    .replace(/@(['"])\r?\n[\s\S]*?\r?\n\1@/g, ' ')
    .replace(/"(?:[^"\\]|\\.)*"|'[^']*'/g, '""')
    .split(/&&|\|\||[;|&\n()`]/)
    .map(s => s.trim().replace(WRAPPERS, ''))
    .filter(Boolean)
}

export function checkCommand(command: string): string | undefined {
  for (const segment of segments(command)) for (const [rule, why] of RULES) if (rule.test(segment)) return why
  return undefined
}

export function checkMcp(tool: string): string | undefined {
  if (!tool.startsWith('mcp__')) return undefined
  const name = tool.split('__').slice(2).join('__')
  return MCP_WRITE.test(name) ? `usar ${tool}, que publica o cambia algo fuera del proyecto` : undefined
}

const deny = (why: string) =>
  `subagent-guard: los subagentes no pueden ${why}. Eso lo decide y lo ejecuta la sesión principal: ` +
  'termina tu tarea sin ese paso y descríbelo en tu reporte (qué comando y por qué) para que Claude o el usuario lo ejecuten.'

export const register: Register = on => {
  on('tool.call', { tool: ['Bash', 'PowerShell', 'Monitor'] }, ($, e, next) => {
    if (!e.agentId) return next(e)
    const why = checkCommand(e.command ?? '')
    return why ? { deny: deny(why) } : next(e)
  }).catch(($, e, next) => (next.called ? next(e) : { deny: 'subagent-guard: la validación falló; no se ejecutó el comando.' }))

  on('tool.call', ($, e, next) => {
    if (!e.agentId) return next(e)
    const why = checkMcp(String(e.tool))
    return why ? { deny: deny(why) } : next(e)
  }).catch(($, e, next) => (next.called ? next(e) : { deny: 'subagent-guard: la validación falló; no se ejecutó la herramienta.' }))
}
