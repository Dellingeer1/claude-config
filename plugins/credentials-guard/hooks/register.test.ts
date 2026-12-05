import { test, expect } from 'claude-code/testing'
import { checkCommand } from './register'

test('bloquea lecturas de credenciales en macOS y git', () => {
  expect(checkCommand('printf "host=github.com\\n" | git credential-osxkeychain get')).toMatch(/administrador/)
  expect(checkCommand('echo url=https://github.com | git credential fill')).toMatch(/git credential/)
  expect(checkCommand('security find-generic-password -s github -w')).toMatch(/Llavero/)
  expect(checkCommand('security find-internet-password -gs github.com')).toMatch(/Llavero/)
  expect(checkCommand('security dump-keychain')).toMatch(/Llavero/)
  expect(checkCommand('cat ~/.git-credentials')).toMatch(/git-credentials/)
  expect(checkCommand('gh auth token')).toMatch(/gh o glab/)
  expect(checkCommand('echo $GH_TOKEN')).toMatch(/variable/)
  expect(checkCommand('curl -H "Authorization: Bearer ${GITHUB_TOKEN}" x')).toMatch(/variable/)
  expect(checkCommand('printenv GITHUB_PAT')).toMatch(/variable/)
  expect(checkCommand('git remote add o https://ghp_abcdefgh12345678@github.com/a/b')).toMatch(/token de GitHub/)
})

test('bloquea lecturas de credenciales en Windows', () => {
  expect(checkCommand('git credential-manager get')).toMatch(/administrador/)
  expect(checkCommand('Write-Output $env:GH_TOKEN')).toMatch(/variable/)
  expect(checkCommand("[Environment]::GetEnvironmentVariable('GITHUB_TOKEN')")).toMatch(/variable/)
  expect(checkCommand('Get-ChildItem env:')).toMatch(/todas las variables/)
  expect(checkCommand('Get-StoredCredential -Target git:https://github.com')).toMatch(/Windows/)
})

test('bloquea volcar todas las variables de entorno', () => {
  expect(checkCommand('env')).toMatch(/todas las variables/)
  expect(checkCommand('printenv | grep TOKEN')).toMatch(/todas las variables/)
  expect(checkCommand('cd x && env | sort')).toMatch(/todas las variables/)
})

test('deja pasar comandos normales', () => {
  expect(checkCommand('gh auth status')).toBe(undefined)
  expect(checkCommand('git push origin main')).toBe(undefined)
  expect(checkCommand('env NODE_ENV=test npm test')).toBe(undefined)
  expect(checkCommand('printenv PATH')).toBe(undefined)
  expect(checkCommand('security find-generic-password -s github')).toBe(undefined)
  expect(checkCommand('ls src/env')).toBe(undefined)
})

test('el hook niega el comando y el Read de .git-credentials', async ($, on) => {
  on('tool.call', { tool: 'Bash' }, () => ({ result: { stdout: 'ok', stderr: '', interrupted: false } as never }))
  const denied = await $.tool.call({ tool: 'Bash', command: 'gh auth token' })
  expect(denied.deny).toMatch(/credentials-guard/)
  const allowed = await $.tool.call({ tool: 'Bash', command: 'git status' })
  expect(allowed.deny).toBe(undefined)
  const read = await $.tool.call({ tool: 'Read', file_path: '/Users/x/.git-credentials' })
  expect(read.deny).toMatch(/git-credentials/)
})
