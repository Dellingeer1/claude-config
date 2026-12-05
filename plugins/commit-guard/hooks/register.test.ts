import { test, expect, type Engine } from 'claude-code/testing'

const GOOD = `fix(censura): corrige el tachado de RUT en PDF escaneados

* agrega patrón para RUT sin puntos
* actualiza la prueba de regresión`

const heredoc = (msg: string, flags = '') =>
  `git commit${flags} -m "$(cat <<'EOF'\n${msg}\nEOF\n)"`

test('acepta un commit válido sin tocar la identidad', async ($, on) => {
  const ran: string[] = []
  on('tool.call', { tool: 'Bash' }, ($, e) => {
    ran.push(e.command)
    return { result: { stdout: '', stderr: '', interrupted: false } as never }
  })
  const r = await $.tool.call({ tool: 'Bash', command: heredoc(GOOD) })
  expect(r.isError).toBe(undefined)
  expect(ran[0]).toBe(heredoc(GOOD))
})

test('acepta -m múltiples en PowerShell', async ($, on) => {
  const ran: string[] = []
  on('tool.call', { tool: 'PowerShell' }, ($, e) => {
    ran.push(e.command)
    return { result: {} as never }
  })
  const cmd = `git commit -m "feat(api): agrega endpoint de versión pública" -m "* implementa el servicio de censura\n* configura la ruta"`
  const r = await $.tool.call({ tool: 'PowerShell', command: cmd })
  expect(r.isError).toBe(undefined)
  expect(ran.length).toBe(1)
})

const rejects = async ($: Engine, command: string, why: RegExp) => {
  const r = await $.tool.call({ tool: 'Bash', command })
  expect(r.deny ?? (r.isError ? r.text : undefined)).toMatch(why)
}

test('acepta títulos sin alcance, sin cuerpo o con cuerpo libre', async ($, on) => {
  on('tool.call', { tool: 'Bash' }, () => ({ result: { stdout: '', stderr: '', interrupted: false } as never }))
  for (const msg of [
    'fix: corrige el cálculo del total',
    'docs(settings): actualiza CLAUDE.md global',
    'feat(api)!: cambia el contrato de la versión\n\nEl endpoint antiguo deja de responder.\nSe migran los clientes.',
  ]) {
    const r = await $.tool.call({ tool: 'Bash', command: heredoc(msg) })
    expect(r.deny).toBe(undefined)
  }
})

test('rechaza títulos fuera de formato', async $ => {
  await rejects($, heredoc('corrige el cálculo del total'), /no sigue/)
  await rejects($, heredoc('arreglo(api): corrige el endpoint'), /no sigue/)
  await rejects($, heredoc('fix(api): corrige el endpoint\n* sin línea en blanco'), /línea en blanco/)
})

test('rechaza tráiler de coautoría o atribución a IA', async $ => {
  await rejects($, heredoc(`${GOOD}\n\nCo-authored-by: Otra Persona <otra@ejemplo.cl>`), /Co-authored-by/)
  await rejects($, heredoc(`${GOOD}\n\nCo-Authored-By: Claude <noreply@anthropic.com>`), /Claude/)
  await rejects($, heredoc(`${GOOD}\n\n🤖 Generated with [Claude Code](https://claude.com/claude-code)`), /IA/)
})

test('rechaza --no-verify, push forzado y commits sin mensaje', async $ => {
  await rejects($, heredoc(GOOD, ' --no-verify'), /no-verify/)
  await rejects($, heredoc(GOOD, ' -n'), /no-verify/)
  await rejects($, 'git push --force-with-lease origin main', /historial/)
  await rejects($, 'git push origin +main', /historial/)
  await rejects($, 'git filter-branch --tree-filter x HEAD', /historial/)
  await rejects($, heredoc('corrige algo', ' --amend'), /no sigue/)
  await rejects($, 'git commit', /mensaje explícito/)
  await rejects($, 'git push --force origin main', /historial/)
  await rejects($, heredoc(GOOD, ' --author="Otra <otra@ejemplo.cl>"'), /autor/)
})

test('deja pasar comandos que no son commits', async ($, on) => {
  on('tool.call', { tool: 'Bash' }, () => ({ result: { stdout: 'ok', stderr: '', interrupted: false } as never }))
  const r = await $.tool.call({ tool: 'Bash', command: 'git status && git diff --cached' })
  expect(r.isError).toBe(undefined)
})

test('permite corregir commits locales con --amend y rebase', async ($, on) => {
  on('tool.call', { tool: 'Bash' }, () => ({ result: { stdout: '', stderr: '', interrupted: false } as never }))
  for (const command of [
    heredoc(GOOD, ' --amend'),
    'git commit --amend --no-edit',
    'git rebase main',
    'git rebase --continue',
    'git push origin main',
  ]) {
    const r = await $.tool.call({ tool: 'Bash', command })
    expect(r.deny).toBe(undefined)
  }
})
