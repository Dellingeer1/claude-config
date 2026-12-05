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
  on('tool.call', () => ({ result: {} as never }))
  const r = await $.tool.call({ tool: 'Bash', command: 'cat /no/existe/boveda/privado/x.md' })
  expect(r.deny).toBe(undefined)
})

test('el hook deja pasar si la API falla antes de ubicar la bóveda', async ($, on) => {
  on('tool.call', () => ({ result: {} as never }))
  const r = await $.tool.call({ tool: 'Read', file_path: '/cualquier/archivo.md' })
  expect(r.deny).toBe(undefined)
})
