import { test, expect } from 'claude-code/testing'
import { checkCommand, checkMcp } from './register'

const blocks = (command: string, why: RegExp) => expect(checkCommand(command)).toMatch(why)
const allows = (command: string) => expect(checkCommand(command)).toBe(undefined)

test('bloquea commits, push y cambios de historial o del árbol de trabajo', () => {
  for (const command of [
    'git commit -m "feat: agrega el login"', 'git push origin main', 'git -C repo push', 'git reset --hard HEAD~1',
    'git rebase main', 'git checkout -- src/app.ts', 'git switch -c nueva', 'git restore .', 'git clean -fd',
    'git merge feature', 'git cherry-pick abc123', 'git stash', 'git stash pop', 'git tag v1.0.0',
    'git branch nueva', 'git branch -D vieja', 'git config user.email "otra@ejemplo.cl"', 'git worktree add ../x',
    'cd repo && git add . && git commit -m "x"',
  ])
    blocks(command, /git|ramas|tags|worktrees/)
})

test('deja leer el repositorio', () => {
  for (const command of [
    'git status', 'git diff --stat', 'git log --oneline -10', 'git show HEAD', 'git stash list', 'git branch -a',
    'git branch --show-current', 'git tag -l', 'git config user.email', 'git config --get remote.origin.url',
    'git worktree list', 'git blame src/app.ts', 'git fetch origin',
  ])
    allows(command)
})

test('bloquea instalaciones, despliegues, sudo y rm -rf', () => {
  for (const command of ['npm install', 'npm i lodash', 'npm ci', 'pnpm add zod', 'yarn', 'yarn add zod', 'bun install',
    'pip install requests', 'python3 -m pip install requests', 'uv add httpx', 'uv sync', 'poetry install', 'brew install jq',
    'cargo add serde', 'go get example.com/x', 'dotnet add package Newtonsoft.Json', 'apt-get install curl'])
    blocks(command, /paquetes/)
  for (const command of ['npm publish', 'cargo publish'])
    blocks(command, /paquetes/)
  for (const command of ['vercel --prod', 'docker push registro/app:1', 'kubectl apply -f k8s/', 'terraform apply',
    'firebase deploy', 'aws s3 sync dist s3://sitio', 'gcloud run deploy api'])
    blocks(command, /desplegar/)
  blocks('sudo rm /etc/hosts', /sudo/)
  blocks('rm -rf dist', /rm -rf/)
  blocks('rm -r -f build', /rm -rf/)
  blocks('find . -name "*.tmp" | xargs rm -rf', /rm -rf/)
})

test('deja correr tests, builds y comandos de lectura', () => {
  for (const command of [
    'npm test', 'npm run build', 'pnpm lint', 'yarn test', 'bun test', 'uv run pytest', 'cargo test', 'go test ./...',
    'docker build -t app .', 'kubectl get pods', 'terraform plan', 'rm -r tmp/salida', 'rm archivo.txt',
    'echo "luego ejecuta npm install y git push"', 'gh pr view 12', 'gh pr list', 'gh run view 99 --log',
    'gh api repos/o/r/pulls', 'gh --version',
  ])
    allows(command)
})

test('bloquea cambios en GitHub con gh', () => {
  for (const command of ['gh pr create --fill', 'gh pr merge 12', 'gh pr checkout 12', 'gh issue comment 3 -b hola',
    'gh release create v1', 'gh repo delete o/r', 'gh workflow run ci.yml'])
    blocks(command, /GitHub/)
  blocks('gh api repos/o/r/issues -X POST -f title=x', /GitHub/)
  blocks('gh api repos/o/r/issues -f title=x', /GitHub/)
})

test('bloquea herramientas MCP que publican o cambian algo afuera', () => {
  expect(checkMcp('mcp__github__create_pull_request')).toMatch(/publica/)
  expect(checkMcp('mcp__github__merge_pull_request')).toMatch(/publica/)
  expect(checkMcp('mcp__github__push_files')).toMatch(/publica/)
  expect(checkMcp('mcp__github__get_pull_request')).toBe(undefined)
  expect(checkMcp('mcp__dota2__descargar_partidas')).toBe(undefined)
})

test('solo aplica a subagentes: la sesión principal sigue libre', async ($, on) => {
  on('tool.call', () => ({ result: { stdout: '', stderr: '', interrupted: false } as never }))
  const main = await $.tool.call({ tool: 'Bash', command: 'git push --force origin main' })
  expect(main.deny).toBe(undefined)
  const sub = await $.tool.call({ tool: 'Bash', command: 'git push origin main', agentId: 'a1' })
  expect(sub.deny).toMatch(/subagent-guard/)
  const subRead = await $.tool.call({ tool: 'Bash', command: 'git status', agentId: 'a1' })
  expect(subRead.deny).toBe(undefined)
  const subMonitor = await $.tool.call({ tool: 'Monitor', command: 'npm install', description: 'x', timeout_ms: 1000, agentId: 'a1' })
  expect(subMonitor.deny).toMatch(/subagent-guard/)
  const mcpMain = await $.tool.call({ tool: 'mcp__github__create_pull_request', title: 'x' } as never)
  expect(mcpMain.deny).toBe(undefined)
  const mcpSub = await $.tool.call({ tool: 'mcp__github__create_pull_request', title: 'x', agentId: 'a1' } as never)
  expect(mcpSub.deny).toMatch(/subagent-guard/)
})
