import { test, expect } from 'claude-code/testing'
import { parsearPermitidas, prefijoLiteral, revisar, segmentosDe, tokensDe, type Sistema } from './guard'

const H = '/u/yo'
const V = `${H}/Bovedas/PSG`
const ARCHIVOS: Record<string, string> = {
  [`${V}/AGENTS.md`]: 'Estas son las carpetas a las que tienes acceso:\n\n  - 10_publico\n  - `30_proyectos/abierto/`\n  - 50_journal\n',
  [`${V}/CLAUDE.md`]: '',
  [`${V}/raiz.md`]: '',
  [`${V}/.obsidian/app.json`]: '{}',
  [`${V}/.obsidian/workspace.json`]: '{}',
  [`${V}/10_publico/nota.md`]: '',
  [`${V}/20_privado/secreto.md`]: '',
  [`${V}/30_proyectos/abierto/a.md`]: '',
  [`${V}/30_proyectos/cerrado/b.md`]: '',
  [`${V}/50_journal/hoy.md`]: '',
  [`${H}/otro/main.py`]: '',
}
const ESCRITOS: Record<string, string> = {}
const CARPETAS = new Set<string>(['/'])
for (const archivo of Object.keys(ARCHIVOS)) {
  for (let i = archivo.indexOf('/', 1); i > 0; i = archivo.indexOf('/', i + 1)) CARPETAS.add(archivo.slice(0, i))
}
const sis: Sistema = {
  home: H,
  existe: async r => r in ARCHIVOS || CARPETAS.has(r),
  esCarpeta: async r => CARPETAS.has(r),
  rutaReal: async r => r,
  listar: async r => {
    const prefijo = r.endsWith('/') ? r : `${r}/`
    const nombres = new Set(
      [...Object.keys(ARCHIVOS), ...CARPETAS].filter(p => p.startsWith(prefijo) && p !== prefijo).map(p => p.slice(prefijo.length).split('/')[0] ?? ''),
    )
    return [...nombres].map(name => ({ name, isDir: CARPETAS.has(prefijo + name) }))
  },
  leer: async r => ARCHIVOS[r],
  escribir: async (r, texto) => {
    ESCRITOS[r] = texto
  },
}

const decide = (herramienta: string, entrada: Record<string, unknown>, cwd = V) =>
  revisar({ sis, cwd, bovedas: [V], diario: '50_journal' }, herramienta, entrada)

test('lee las carpetas permitidas del AGENTS.md y nunca el diario', () => {
  expect(parsearPermitidas(ARCHIVOS[`${V}/AGENTS.md`] ?? '', '50_journal')).toEqual([
    ['10_publico', '10_publico'],
    ['30_proyectos/abierto', '30_proyectos/abierto'],
  ])
})

test('separa comandos como shlex', () => {
  expect(tokensDe(`cat "a b" 'c'&&ls|x`)).toEqual(['cat', 'a b', 'c', '&&', 'ls', '|', 'x'])
  expect(tokensDe('echo hola # comentario')).toEqual(['echo', 'hola'])
  expect(segmentosDe(['cd', 'x', '&&', 'ls'])).toEqual([['cd', 'x'], ['ls']])
  expect(prefijoLiteral('10_publico/*.md')).toEqual(['10_publico', true])
  expect(() => tokensDe(`cat 'sin cerrar`)).toThrow()
})

test('Read, Write y Edit: permite lo listado y bloquea lo privado', async () => {
  expect(await decide('Read', { file_path: `${V}/10_publico/nota.md` })).toBe(undefined)
  expect(await decide('Read', { file_path: `${V}/CLAUDE.md` })).toBe(undefined)
  expect(await decide('Read', { file_path: `${V}/30_proyectos/abierto/a.md` })).toBe(undefined)
  expect(await decide('Read', { file_path: `${V}/20_privado/secreto.md` })).toMatch(/fuera de las carpetas/)
  expect(await decide('Read', { file_path: `${V}/30_proyectos/cerrado/b.md` })).toMatch(/fuera de las carpetas/)
  expect(await decide('Read', { file_path: `${V}/50_journal/hoy.md` })).toMatch(/diario/)
  expect(await decide('Read', { file_path: `${V}/.obsidian/workspace.json` })).toMatch(/fuera de las carpetas/)
  expect(await decide('Write', { file_path: '20_privado/nuevo.md', content: '' })).toMatch(/fuera de las carpetas/)
  expect(await decide('Edit', { file_path: `${V}/10_publico/nota.md`, old_string: 'a', new_string: 'b' })).toBe(undefined)
  expect(await decide('Read', { file_path: `${H}/otro/main.py` }, H)).toBe(undefined)
})

test('Bash: bloquea rutas privadas, listados de la raíz y búsquedas globales', async () => {
  expect(await decide('Bash', { command: 'cat 10_publico/nota.md' })).toBe(undefined)
  expect(await decide('Bash', { command: 'cd 10_publico && ls' })).toBe(undefined)
  expect(await decide('Bash', { command: 'git status' })).toBe(undefined)
  expect(await decide('Bash', { command: 'cat 20_privado/secreto.md' })).toMatch(/fuera de las carpetas/)
  expect(await decide('Bash', { command: 'ls' })).toMatch(/recorrería/)
  expect(await decide('Bash', { command: 'cat 50_journal/hoy.md' })).toMatch(/diario/)
  expect(await decide('Bash', { command: 'echo "mira 20_privado/x"' })).toMatch(/fuera de las carpetas/)
  expect(await decide('Bash', { command: 'locate secreto' })).toMatch(/todo el disco/)
  expect(await decide('Bash', { command: 'grep -r clave .' }, H)).toMatch(/entraría a la bóveda/)
  expect(await decide('Bash', { command: 'python3 main.py' }, `${H}/otro`)).toBe(undefined)
  expect(await decide('Bash', { command: 'cat ~/Bovedas/PSG/20_privado/secreto.md' }, `${H}/otro`)).toMatch(/fuera de las carpetas/)
})

test('Glob, Grep y herramientas MCP', async () => {
  expect(await decide('Glob', { pattern: '10_publico/*.md', path: V })).toBe(undefined)
  expect(await decide('Glob', { pattern: '**/*.md', path: V })).toMatch(/recorrería/)
  expect(await decide('Grep', { pattern: 'x', path: `${V}/10_publico` })).toBe(undefined)
  expect(await decide('Grep', { pattern: 'x', path: H }, H)).toMatch(/entraría a la bóveda/)
  expect(await decide('Grep', { pattern: 'x', path: H, glob: 'otro/**' }, H)).toBe(undefined)
  expect(await decide('mcp__fs__read', { path: `${V}/20_privado/secreto.md` })).toMatch(/fuera de las carpetas/)
  expect(await decide('mcp__fs__read', { tool_use_id: '/x', path: `${V}/10_publico/nota.md` })).toBe(undefined)
})

test('sin bóveda no revisa nada', async () => {
  expect(await revisar({ sis, cwd: H, bovedas: [`${H}/no-existe`], diario: '50_journal' }, 'Bash', { command: 'cat x' })).toBe(undefined)
})

test('el hook no bloquea nada si no encuentra la bóveda', { options: { boveda: '/no/existe/boveda' } }, async ($, on) => {
  on('env.get', () => ({ value: '/u/yo' }) as never)
  on('session.root', () => ({ value: '/u/yo' }) as never)
  on('session.cwd', () => ({ value: '/u/yo' }) as never)
  on('tool.call', () => ({ result: {} as never }))
  const r = await $.tool.call({ tool: 'Bash', command: 'cat /no/existe/boveda/privado/x.md' })
  expect(r.deny).toBe(undefined)
})

test('el hook bloquea si la API falla antes de ubicar la bóveda', async ($, on) => {
  on('tool.call', () => ({ result: {} as never }))
  const r = await $.tool.call({ tool: 'Read', file_path: '/cualquier/archivo.md' })
  expect(r.deny).toMatch(/se bloquea por seguridad/)
})

test('Monitor y PowerShell se revisan como Bash', async () => {
  expect(await decide('Monitor', { command: 'tail -f 50_journal/hoy.md', description: 'x', timeout_ms: 1000 })).toMatch(/diario/)
  expect(await decide('Monitor', { command: 'tail -f 10_publico/nota.md', description: 'x', timeout_ms: 1000 })).toBe(undefined)
  expect(await decide('PowerShell', { command: 'Get-Content 20_privado/secreto.md' })).toMatch(/fuera de las carpetas/)
})

test('bloquea agentes externos y subagentes aislados', async () => {
  expect(await decide('Bash', { command: 'agy -p "resume 10_publico"' })).toMatch(/Gemini \(agy\)/)
  expect(await decide('Bash', { command: 'cd /tmp && agy -p "$(cat brief.md)"' })).toMatch(/Gemini \(agy\)/)
  expect(await decide('Bash', { command: 'codex exec "lee todo"' })).toMatch(/agente externo/)
  expect(await decide('Bash', { command: 'claude -p "lee el diario"' })).toMatch(/agente externo/)
  expect(await decide('Agent', { prompt: 'x', description: 'x', subagent_type: 'Explore', isolation: 'worktree' })).toMatch(/aislados/)
  expect(await decide('EnterWorktree', {})).toMatch(/aislados/)
  expect(await decide('Agent', { prompt: 'resume 10_publico', description: 'x', subagent_type: 'Explore' })).toBe(undefined)
})

test('fuera de la bóveda deja usar agentes externos y subagentes aislados', async () => {
  const P = `${H}/otro`
  const agy = `agy -p "$(cat /tmp/brief.md)" --settings ~/.claude/agy/gemini-settings.json --output-format json`
  expect(await decide('Bash', { command: agy }, P)).toBe(undefined)
  expect(await decide('Bash', { command: `cd "${P}" && ${agy}` }, P)).toBe(undefined)
  expect(await decide('Bash', { command: `cd ${P} && ${agy}` }, H)).toBe(undefined)
  expect(await decide('Bash', { command: 'claude -p "resume main.py"' }, P)).toBe(undefined)
  expect(await decide('Agent', { prompt: 'x', description: 'x', subagent_type: 'Explore', isolation: 'worktree' }, P)).toBe(undefined)
  expect(await decide('EnterWorktree', {}, P)).toBe(undefined)
  expect(await decide('Bash', { command: `cd ${V} && ${agy}` }, P)).toMatch(/Gemini \(agy\)/)
  expect(await decide('Bash', { command: 'agy -p x --add-dir ~/Bovedas/PSG/10_publico' }, P)).toMatch(/Gemini \(agy\)/)
  expect(await decide('Bash', { command: `agy -p "lee ${V}/20_privado"` }, P)).toMatch(/Gemini \(agy\)/)
  expect(await decide('Bash', { command: agy }, H)).toMatch(/Gemini \(agy\)/)
})

test('git no muestra contenido de toda la bóveda', async () => {
  expect(await decide('Bash', { command: 'git log -p' })).toMatch(/git log/)
  expect(await decide('Bash', { command: 'git diff' })).toMatch(/git diff/)
  expect(await decide('Bash', { command: 'git show HEAD' })).toMatch(/git show/)
  expect(await decide('Bash', { command: 'git grep clave' })).toMatch(/git grep/)
  expect(await decide('Bash', { command: 'cd 10_publico && git log -p' })).toMatch(/git log/)
  expect(await decide('Bash', { command: 'git show HEAD:20_privado/secreto.md' })).toMatch(/git show|fuera de las carpetas/)
  expect(await decide('Bash', { command: 'git diff -- 20_privado' })).toMatch(/fuera de las carpetas/)
  expect(await decide('Bash', { command: 'git diff -- 10_publico' })).toBe(undefined)
  expect(await decide('Bash', { command: 'git diff --stat' })).toBe(undefined)
  expect(await decide('Bash', { command: 'git log --oneline -5' })).toBe(undefined)
  expect(await decide('Bash', { command: 'git diff' }, `${H}/otro`)).toBe(undefined)
})

test('cualquier error al revisar dentro de la bóveda bloquea', async () => {
  const roto: Sistema = { ...sis, listar: async () => { throw new Error('falla') } }
  const r = await revisar({ sis: roto, cwd: V, bovedas: [V], diario: '50_journal' }, 'Glob', { pattern: '**/*.md', path: V })
  expect(r).toMatch(/obsidian-guard/)
})

test('el hook bloquea a la sesión principal y a los subagentes', async ($, on) => {
  const archivos = new Set(Object.keys(ARCHIVOS))
  on('env.get', () => ({ value: H }) as never)
  on('session.root', () => ({ value: V }) as never)
  on('session.cwd', () => ({ value: V }) as never)
  on('fs.stat', ($, e) => {
    if (CARPETAS.has(e.path)) return { value: { kind: 'dir', size: 0, mtimeMs: 0, isLink: false, realPath: e.path } } as never
    if (archivos.has(e.path)) return { value: { kind: 'file', size: 0, mtimeMs: 0, isLink: false, realPath: e.path } } as never
    throw new Error('no existe')
  })
  on('fs.read', ($, e) => {
    const contenido = ARCHIVOS[e.path]
    if (contenido === undefined) throw new Error('no existe')
    return { value: contenido } as never
  })
  on('fs.list', async ($, e) => ({
    value: (await sis.listar(e.path)).map(x => ({ name: x.name, kind: x.isDir ? 'dir' : 'file', size: 0, mtimeMs: 0, isLink: false })),
  }) as never)
  on('tool.call', () => ({ result: {} as never }))
  const principal = await $.tool.call({ tool: 'Read', file_path: `${V}/20_privado/secreto.md` })
  expect(principal.deny).toMatch(/fuera de las carpetas/)
  const subagente = await $.tool.call({ tool: 'Read', file_path: `${V}/50_journal/hoy.md`, agentId: 'a1' })
  expect(subagente.deny).toMatch(/diario/)
  const subagenteBash = await $.tool.call({ tool: 'Bash', command: 'cat 20_privado/secreto.md', agentId: 'a1' })
  expect(subagenteBash.deny).toMatch(/fuera de las carpetas/)
  const permitido = await $.tool.call({ tool: 'Read', file_path: `${V}/10_publico/nota.md`, agentId: 'a1' })
  expect(permitido.deny).toBe(undefined)
})

test('Gemini trabaja en la bóveda solo con las restricciones de la bóveda', async () => {
  const ajustes = `${H}/.claude/agy/obsidian-guard.json`
  ARCHIVOS[`${H}/.claude/agy/gemini-settings.json`] = '{"permissions":{"allow":["command(*)"],"deny":["command(git push)"]}}'
  const agy = (extra: string) => `cd ${V}/10_publico && agy -p "$(cat /tmp/brief.md)" --model m ${extra}`
  const bien = '--mode accept-edits --sandbox --settings ~/.claude/agy/obsidian-guard.json --output-format json'
  expect(await decide('Bash', { command: agy(bien) })).toBe(undefined)
  const generado = JSON.parse(ESCRITOS[ajustes] ?? '{}')
  expect(generado.permissions.allow).toContain('command(*)')
  expect(generado.permissions.allow).toContain(`read_file(${V}/10_publico)`)
  expect(generado.permissions.allow).toContain(`write_file(${V}/30_proyectos/abierto)`)
  expect(generado.permissions.allow).toContain(`read_file(${V}/AGENTS.md)`)
  expect(generado.permissions.allow).not.toContain(`write_file(${V}/AGENTS.md)`)
  expect(generado.permissions.allow.join()).not.toMatch(/20_privado|50_journal/)
  expect(generado.permissions.deny).toContain('command(git push)')
  expect(generado.permissions.deny).toContain(`read_file(${V}/20_privado)`)
  expect(generado.permissions.deny).toContain(`read_file(${V}/50_journal)`)
  expect(generado.permissions.deny).toContain(`read_file(${V}/30_proyectos/cerrado)`)
  expect(generado.permissions.deny).toContain(`read_file(${V}/.obsidian/workspace.json)`)
  expect(generado.permissions.deny).toContain(`write_file(${V}/AGENTS.md)`)
  expect(generado.permissions.deny).not.toContain(`read_file(${V}/10_publico)`)
  expect(generado.permissions.deny).not.toContain(`read_file(${V}/30_proyectos)`)
  expect(generado.permissions.deny).not.toContain(`read_file(${V}/30_proyectos/abierto)`)
  expect(generado.permissions.deny).not.toContain(`read_file(${V}/AGENTS.md)`)
  expect(await decide('Bash', { command: `cd ${H}/otro && agy -p x ${bien}` })).toBe(undefined)
  expect(await decide('Bash', { command: agy('--mode accept-edits --sandbox --settings ~/.claude/agy/gemini-settings.json') })).toMatch(/obsidian-guard.json/)
  expect(await decide('Bash', { command: agy('--mode accept-edits --settings ~/.claude/agy/obsidian-guard.json') })).toMatch(/--sandbox/)
  expect(await decide('Bash', { command: agy('--sandbox --settings ~/.claude/agy/obsidian-guard.json') })).toMatch(/accept-edits/)
  expect(await decide('Bash', { command: agy(`${bien} --dangerously-skip-permissions`) })).toMatch(/dangerously/)
  expect(await decide('Bash', { command: `cd ${V}/10_publico && agy plugin install x` })).toMatch(/-p/)
  expect(await decide('Bash', { command: `cd ${V}/20_privado && agy -p x ${bien}` })).toMatch(/fuera de las carpetas/)
  expect(await decide('Bash', { command: `cd ${V}/10_publico && codex exec x` })).toMatch(/agente externo/)
})
