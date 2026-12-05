import { test, expect } from 'claude-code/testing'
import { addedComments, applyEdit, langOf } from './register'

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
