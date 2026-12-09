import { test, expect } from 'claude-code/testing'
import { addedComments, applyEdit, langOf, parseStatus, planShell } from './register'

test('reconoce el lenguaje por extensión o nombre', () => {
  expect(langOf('/a/b/main.ts')).toBe('ts')
  expect(langOf('C:\\repo\\script.PS1')).toBe('ps1')
  expect(langOf('/a/Dockerfile.prod')).toBe('dockerfile')
  expect(langOf('/a/Makefile')).toBe('mk')
  expect(langOf('/a/README.md')).toBe(undefined)
  expect(langOf('/a/data.json')).toBe(undefined)
})

test('detecta comentarios nuevos en lenguajes con //, # y --', () => {
  expect(addedComments('const a = 1\n', 'const a = 1\n// suma uno\n', 'ts')).toEqual(['suma uno'])
  expect(addedComments('', 'let x = 1 /* bloque */\n', 'js')).toEqual(['bloque'])
  expect(addedComments('', 'x = 1  # explica\n', 'py')).toEqual(['explica'])
  expect(addedComments('', 'def f():\n    """Docstring."""\n    return 1\n', 'py')).toEqual(['Docstring.'])
  expect(addedComments('', 'SELECT 1; -- nota\n', 'sql')).toEqual(['nota'])
  expect(addedComments('', '<div><!-- aviso --></div>\n', 'html')).toEqual(['aviso'])
})

test('ignora marcadores dentro de strings, directivas y shebang', () => {
  expect(addedComments('', 'const u = "http://x.cl/#a"\n', 'ts')).toEqual([])
  expect(addedComments('', "s = 'texto # no es comentario'\n", 'py')).toEqual([])
  expect(addedComments('', 'echo "$#" ${#arr[@]}\n', 'sh')).toEqual([])
  expect(addedComments('', '#!/bin/bash\necho hola\n', 'sh')).toEqual([])
  expect(addedComments('', 'x = 1  # noqa: E501\n', 'py')).toEqual([])
  expect(addedComments('', 'const a: any = 1 // eslint-disable-line\n', 'ts')).toEqual([])
})

test('no cuenta comentarios que ya existían', () => {
  const before = 'const a = 1 // viejo\n'
  expect(addedComments(before, before + 'const b = 2\n', 'ts')).toEqual([])
  expect(addedComments(before, before + 'const b = 2 // viejo\n', 'ts')).toEqual(['viejo'])
})

test('aplica ediciones sin interpretar $ en el reemplazo', () => {
  expect(applyEdit('a b a', 'a', '$&', false)).toBe('$& b a')
  expect(applyEdit('a b a', 'a', 'c', true)).toBe('c b c')
  expect(applyEdit('abc', 'z', 'y', false)).toBe(undefined)
  expect(applyEdit('abc', '', 'd', false)).toBe('abcd')
})

test('el hook rechaza Write y Edit con comentarios y deja pasar el resto', async ($, on) => {
  on('tool.call', () => ({ result: {} as never }))
  const path = '/no/existe/no-comments-guard-test.ts'
  const write = await $.tool.call({ tool: 'Write', file_path: path, content: 'const a = 1 // nuevo\n' })
  expect(write.deny).toMatch(/no-comments-guard/)
  const edit = await $.tool.call({ tool: 'Edit', file_path: path, old_string: 'a = 1', new_string: 'a = 2 /* x */' })
  expect(edit.deny).toMatch(/x/)
  const clean = await $.tool.call({ tool: 'Write', file_path: path, content: 'const a = 1\n' })
  expect(clean.deny).toBe(undefined)
  const doc = await $.tool.call({ tool: 'Write', file_path: '/no/existe/notas.md', content: '# Título\n' })
  expect(doc.deny).toBe(undefined)
})

test('no confunde expresiones regulares de JS y TS con comentarios', () => {
  expect(addedComments('', 'const u = /https?:\\/\\//.test(x)\n', 'ts')).toEqual([])
  expect(addedComments('', 'const p = s.replace(/\\/+$/, "")\n', 'ts')).toEqual([])
  expect(addedComments('', 'if (ok) return /a\\/\\//g.test(x)\n', 'js')).toEqual([])
  expect(addedComments('', 'const r = a / b // nota\n', 'ts')).toEqual(['nota'])
  expect(addedComments('', 'const r = /a\\/\\//g // nota\n', 'ts')).toEqual(['nota'])
  expect(addedComments('', 'const v = <p>x</p> // nota\n', 'tsx')).toEqual(['nota'])
})

const ok = { result: { stdout: 'listo', stderr: '', interrupted: false } as never }
const run = (stdout: string, exitCode = 0) =>
  ({ value: { exitCode, stdout, stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }) as never

test('lee qué escribe un comando de shell', () => {
  const heredoc = planShell("cat > src/a.ts <<'EOF'\nconst a = 1\nEOF", '/repo', '/u')
  expect(heredoc.inline).toEqual([{ path: '/repo/src/a.ts', content: 'const a = 1\n', append: false }])
  expect(heredoc.targets).toEqual(['/repo/src/a.ts'])
  const cd = planShell("cd src && cat <<'EOF' >> b.py\nx = 1\nEOF", '/repo', '/u')
  expect(cd.inline).toEqual([{ path: '/repo/src/b.py', content: 'x = 1\n', append: true }])
  expect(planShell('echo "const b = 2" >> ~/x/a.ts', '/repo', '/u').inline).toEqual([{ path: '/u/x/a.ts', content: 'const b = 2\n', append: true }])
  expect(planShell("sed -i '' 's/a/b/' src/a.ts", '/repo', '/u').targets).toEqual(['/repo/src/a.ts'])
  expect(planShell('cp plantilla.txt src/c.ts', '/repo', '/u').targets).toEqual(['/repo/src/c.ts'])
  expect(planShell('cd /proyecto && agy -p "$(cat /tmp/brief.md)"', '/repo', '/u').agy).toBe('/proyecto')
  const commit = planShell(`git commit -m "$(cat <<'EOF'\nfix: corrige el login\nEOF\n)"`, '/repo', '/u')
  expect(commit.inline).toEqual([])
  expect(commit.targets).toEqual([])
  expect(planShell('npm test 2>&1 | tail -5', '/repo', '/u').targets).toEqual([])
  expect(planShell(`node -e "[1].map(x => x + 1)"`, '/repo', '/u').targets).toEqual([])
})

test('lee el estado de git', () => {
  expect(parseStatus(' M src/a.ts\0?? nuevo.py\0R  nuevo.ts\0viejo.ts\0 M README.md\0')).toEqual(['src/a.ts', 'nuevo.py', 'nuevo.ts'])
})

test('el hook rechaza comentarios escritos con Bash antes de ejecutarlo', async ($, on) => {
  const ran: string[] = []
  on('session.cwd', () => ({ value: '/repo' }) as never)
  on('env.get', () => ({ value: '/u' }) as never)
  on('fs.read', () => {
    throw new Error('no existe')
  })
  on('tool.call', { tool: 'Bash' }, ($, e) => {
    ran.push(e.command)
    return ok
  })
  const heredoc = await $.tool.call({ tool: 'Bash', command: "cat > src/a.ts <<'EOF'\nconst a = 1 // explica\nEOF" })
  expect(heredoc.deny).toMatch(/no-comments-guard/)
  const echo = await $.tool.call({ tool: 'Bash', command: 'echo "x = 1  # explica" >> src/b.py' })
  expect(echo.deny).toMatch(/no-comments-guard/)
  const clean = await $.tool.call({ tool: 'Bash', command: "cat > src/a.ts <<'EOF'\nconst a = 1\nEOF" })
  expect(clean.deny).toBe(undefined)
  expect(ran.length).toBe(1)
})

test('el hook detecta comentarios que deja un comando que edita en el lugar', async ($, on) => {
  let content = 'const a = 1\n'
  on('session.cwd', () => ({ value: '/repo' }) as never)
  on('env.get', () => ({ value: '/u' }) as never)
  on('fs.read', () => ({ value: content }) as never)
  on('tool.call', { tool: 'Bash' }, () => {
    content = 'const a = 1 // explica\n'
    return ok
  })
  const r = await $.tool.call({ tool: 'Bash', command: "sed -i '' 's/1$/1 x/' src/a.ts" })
  expect(r.deny).toMatch(/dejó comentarios nuevos/)
  expect(r.deny).toMatch(/explica/)
  expect(r.deny).toMatch(/listo/)
})

test('el hook detecta comentarios que deja Gemini vía agy', async ($, on) => {
  let ranAgy = false
  on('session.cwd', () => ({ value: '/repo' }) as never)
  on('env.get', () => ({ value: '/u' }) as never)
  on('process.run', ($, e) => {
    const argv = e.argv.join(' ')
    if (argv.includes('rev-parse')) return run('/repo\n')
    if (argv.includes('status')) return run(ranAgy ? ' M src/a.ts\0' : '')
    if (argv.includes('HEAD:src/a.ts')) return run('const a = 1\n')
    return run('', 1)
  })
  on('fs.read', () => ({ value: 'const a = 1 // agregado por gemini\n' }) as never)
  on('tool.call', { tool: 'Bash' }, () => {
    ranAgy = true
    return { result: { stdout: 'conversation_id: abc', stderr: '', interrupted: false } as never }
  })
  const r = await $.tool.call({ tool: 'Bash', command: 'agy -p "$(cat /tmp/brief.md)"', agentId: 'a1' })
  expect(r.deny).toMatch(/src\/a\.ts/)
  expect(r.deny).toMatch(/agregado por gemini/)
  expect(r.deny).toMatch(/conversation_id: abc/)
})

test('el hook bloquea si no puede revisar', async ($, on) => {
  on('session.cwd', () => {
    throw new Error('sin sesión')
  })
  on('tool.call', () => ok)
  const r = await $.tool.call({ tool: 'Bash', command: 'echo "const a = 1" > src/a.ts' })
  expect(r.deny).toMatch(/se bloquea por seguridad/)
  const ls = await $.tool.call({ tool: 'Bash', command: 'ls -la' })
  expect(ls.deny).toBe(undefined)
})
