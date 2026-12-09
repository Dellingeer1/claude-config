import { test, expect } from 'claude-code/testing'
import { checkCommand, isSecretFile, redact } from './register'

const blocks = (command: string, why: RegExp) => expect(checkCommand(command)).toMatch(why)
const allows = (command: string) => expect(checkCommand(command)).toBe(undefined)

test('bloquea lecturas de credenciales en macOS y git', () => {
  blocks('printf "host=github.com\\n" | git credential-osxkeychain get', /administrador/)
  blocks('echo url=https://github.com | git credential fill', /git credential/)
  blocks('security find-generic-password -s github -w', /Llavero/)
  blocks('security find-internet-password -gs github.com', /Llavero/)
  blocks('security dump-keychain', /Llavero/)
  blocks('cat ~/.git-credentials', /git-credentials/)
  blocks('gh auth token', /gh o glab/)
  blocks('gh auth status -t', /gh o glab/)
  blocks('gh auth status --show-token', /gh o glab/)
  blocks('echo $GH_TOKEN', /token de GitHub/)
  blocks('curl -H "Authorization: Bearer ${GITHUB_TOKEN}" x', /token de GitHub/)
  blocks('printenv GITHUB_PAT', /secreto/)
  blocks('git remote add o https://ghp_abcdefgh12345678@github.com/a/b', /token/)
})

test('bloquea lecturas de credenciales en Windows', () => {
  blocks('git credential-manager get', /administrador/)
  blocks('Write-Output $env:GH_TOKEN', /token de GitHub/)
  blocks("[Environment]::GetEnvironmentVariable('GITHUB_TOKEN')", /token de GitHub/)
  blocks('Get-ChildItem env:', /todas las variables/)
  blocks('Get-StoredCredential -Target git:https://github.com', /Windows/)
  blocks('Write-Output $env:OPENAI_API_KEY', /secreto/)
  blocks('Get-Content .env', /\.env/)
})

test('bloquea volcar las variables de entorno', () => {
  for (const command of [
    'env', 'printenv | grep TOKEN', 'cd x && env | sort', 'export -p', 'export', 'set', 'declare -p',
    'cat /proc/self/environ', 'ps eww', 'node -e "console.log(process.env)"', 'python3 -c "import os; print(os.environ)"',
  ])
    blocks(command, /variables de entorno/)
})

test('bloquea leer, copiar o versionar archivos .env y de credenciales', () => {
  blocks('cat .env', /\.env/)
  blocks('cat backend/.env.local', /\.env\.local/)
  blocks('grep MONGO_URI .env', /\.env/)
  blocks('head -n 5 .env.production', /\.env\.production/)
  blocks('cat < .env', /\.env/)
  blocks('cp .env /tmp/respaldo', /copia/)
  blocks('git add .env', /repositorio/)
  blocks('git show HEAD:.env', /\.env/)
  blocks('cat ~/.aws/credentials', /credentials/)
  blocks('cat ~/.npmrc', /npmrc/)
  blocks('cat ~/.ssh/id_ed25519', /id_ed25519/)
  blocks('cat ~/.netrc', /netrc/)
  blocks('cat ~/.pgpass', /pgpass/)
  blocks('openssl rsa -in certs/server.key -text', /server\.key/)
})

test('bloquea imprimir secretos o copiar cadenas de conexión con contraseña', () => {
  blocks('echo $OPENAI_API_KEY', /secreto/)
  blocks('echo "La base es $DATABASE_URL"', /secreto/)
  blocks('printenv MONGO_URI', /secreto/)
  blocks(`node -e "console.log(process.env.DATABASE_URL)"`, /secreto/)
  blocks(`python3 -c "import os; print(os.environ['STRIPE_SECRET_KEY'])"`, /secreto/)
  blocks('mongosh "mongodb://admin:s3cr3t@10.0.0.5/app"', /contraseña/)
})

test('deja pasar comandos normales y el uso de secretos sin imprimirlos', () => {
  for (const command of [
    'gh auth status', 'git push origin main', 'env NODE_ENV=test npm test', 'printenv PATH', 'echo $PATH $NODE_ENV',
    'security find-generic-password -s github', 'ls src/env', 'ls -la', 'cat .env.example', 'cp .env.example .env',
    'echo ".env" >> .gitignore', 'git check-ignore .env', 'git commit -m "chore: ignora .env"', 'source .env && npm run migrate',
    'psql "$DATABASE_URL" -c "SELECT 1"', 'docker compose --env-file .env up -d', 'node --env-file=.env app.js',
    'cat ~/.ssh/id_ed25519.pub', 'cat ~/.ssh/config', 'set -euo pipefail', 'ps aux', 'ps -ef',
    'mongosh "mongodb://172.30.22.95:27017/?tls=true"', 'mongosh "mongodb://app:<password>@host/db"',
    `node -e "connect(process.env.DATABASE_URL).then(() => console.log('ok'))"`.replace("console.log('ok')", 'done()'),
  ])
    allows(command)
})

test('reconoce archivos de secretos', () => {
  expect(isSecretFile('/repo/.env')).toBe(true)
  expect(isSecretFile('C:\\repo\\.env.local')).toBe(true)
  expect(isSecretFile('/repo/.env.example')).toBe(false)
  expect(isSecretFile('/u/yo/.ssh/id_rsa')).toBe(true)
  expect(isSecretFile('/u/yo/.ssh/id_rsa.pub')).toBe(false)
  expect(isSecretFile('/u/yo/.ssh/known_hosts')).toBe(false)
  expect(isSecretFile('/repo/src/env.ts')).toBe(false)
})

test('oculta credenciales en la salida', () => {
  const salida = redact('src/.env:3:API_KEY=zzzzzzzzzz\nDATABASE_URL=postgres://u:p4ss@h/db\nNODE_ENV=dev\nAPI_KEY=your_api_key')
  expect(salida).not.toMatch(/zzzzzzzzzz|p4ss/)
  expect(salida).toMatch(/NODE_ENV=dev/)
  expect(salida).toMatch(/API_KEY=your_api_key/)
  expect(redact('url: mongodb://admin:s3cr3t@10.0.0.5/app')).not.toMatch(/s3cr3t/)
  expect(redact('{"password": "hunter22", "user": "yo"}')).not.toMatch(/hunter22/)
  expect(redact('token ghp_abcdefgh12345678 listo')).not.toMatch(/ghp_/)
  expect(redact('const key = process.env.API_KEY')).toBe('const key = process.env.API_KEY')
})

test('el hook niega comandos, oculta la salida y bloquea Read', async ($, on) => {
  on('tool.call', { tool: 'Bash' }, ($, e) => ({
    result: { stdout: e.command === 'grep -rn KEY .' ? 'src/.env:1:API_KEY=zzzzzzzzzz' : 'ok', stderr: '', interrupted: false } as never,
  }))
  const denied = await $.tool.call({ tool: 'Bash', command: 'gh auth token' })
  expect(denied.deny).toMatch(/credentials-guard/)
  const allowed = await $.tool.call({ tool: 'Bash', command: 'git status' })
  expect(allowed.deny).toBe(undefined)
  const leaked = await $.tool.call({ tool: 'Bash', command: 'grep -rn KEY .' })
  expect(JSON.stringify(leaked)).not.toMatch(/zzzzzzzzzz/)
  expect(JSON.stringify(leaked)).toMatch(/oculto por credentials-guard/)
  const read = await $.tool.call({ tool: 'Read', file_path: '/Users/x/proyecto/.env' })
  expect(read.deny).toMatch(/credenciales/)
  const subagent = await $.tool.call({ tool: 'Bash', command: 'cat .env', agentId: 'a1' })
  expect(subagent.deny).toMatch(/credentials-guard/)
})
