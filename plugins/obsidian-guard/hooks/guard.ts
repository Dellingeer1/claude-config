export type EntradaCarpeta = { name: string; isDir: boolean }

export type Sistema = {
  home: string
  existe(ruta: string): Promise<boolean>
  esCarpeta(ruta: string): Promise<boolean>
  rutaReal(ruta: string): Promise<string>
  listar(ruta: string): Promise<EntradaCarpeta[]>
  leer(ruta: string): Promise<string | undefined>
  escribir(ruta: string, texto: string): Promise<void>
}

type Permitida = [original: string, normalizada: string]
type Boveda = { ruta: string; real: string; permitidas: Permitida[] }
type Tipo = 'fuera' | 'permitido' | 'ancestro_externo' | 'ancestro_interno' | 'raiz' | 'bloqueado' | 'diario'

export type Revision = {
  sis: Sistema
  cwd: string
  bovedas: string[]
  diario: string
}

const ORDEN: Record<Tipo, number> = {
  fuera: 0, permitido: 1, ancestro_externo: 2, ancestro_interno: 3, raiz: 4, bloqueado: 5, diario: 6,
}
const ARCHIVOS_RAIZ = new Set(['agents.md', 'claude.md'])
const OBSIDIAN_PRIVADOS = new Set(['.obsidian/workspace.json', '.obsidian/workspace-mobile.json', '.obsidian/bookmarks.json'])
const MARCA_LISTA = 'estas son las carpetas a las que tienes acceso'
const RECURSIVOS = new Set(['find', 'rg', 'ag', 'ack', 'fd', 'fdfind', 'tree', 'du', 'rsync', 'tar', 'zip', 'locate', 'mdfind'])
const CON_BANDERA_RECURSIVA = new Set(['grep', 'egrep', 'fgrep', 'ls', 'cp', 'rm', 'chmod', 'chown', 'scp'])
const USAN_CARPETA_ACTUAL = new Set(['ls', 'find', 'tree', 'du', 'rg', 'ag', 'ack', 'fd', 'fdfind'])
const INTERPRETES = new Set(['python', 'python3', 'node', 'ruby', 'perl', 'php', 'osascript', 'bash', 'sh', 'zsh', 'deno', 'bun'])
const ENVOLTORIOS = new Set(['sudo', 'env', 'time', 'nohup', 'command', 'exec', 'xargs', 'caffeinate'])
const OPERADORES = '&|;()'
const PATRON_RUTA = /(?:\$\{HOME\}|\$HOME|~|\/)[^\s'"`;|&<>(){}[\],]*/g
const CAMPOS_DEL_MOTOR = new Set(['tool', 'tool_use_id', 'agentId', 'requestMeta'])
const AGENTES_EXTERNOS = new Set(['agy', 'gemini', 'codex', 'aider', 'cursor-agent', 'opencode', 'copilot', 'amp', 'goose', 'qwen', 'crush'])
const GIT_CONTENIDO = new Set(['diff', 'show', 'grep', 'cat-file', 'archive', 'format-patch', 'bundle', 'whatchanged', 'difftool', 'range-diff'])
const GIT_SIN_RUTAS = new Set(['cat-file', 'archive', 'bundle'])
const GIT_SOLO_NOMBRES = new Set(['--stat', '--name-only', '--name-status', '--shortstat', '--numstat', '--summary'])
const esParche = (argumento: string) => /^(?:-p|-u|--patch|--patch-with-stat|--full-diff|-L\S*)$/.test(argumento)

const agenteExterno = (programa: string) =>
  `obsidian-guard: «${programa}» lanza un agente externo que no pasa por esta guardia y podría entrar a las carpetas ` +
  'privadas de la bóveda. En esta bóveda el único agente externo permitido es Gemini (agy), lanzado con las ' +
  `restricciones de la bóveda (--sandbox, --mode accept-edits y --settings ${AJUSTES_AGY}); si no, hazlo tú directamente.`
export const AJUSTES_AGY = '~/.claude/agy/obsidian-guard.json'
const AJUSTES_AGY_BASE = '~/.claude/agy/gemini-settings.json'
const MODOS_AGY = new Set(['accept-edits', 'plan'])
const FLAGS_AGY_PROHIBIDOS = new Set(['--dangerously-skip-permissions', '--remote-agent', '--remote-control'])
const agyMalLanzado = (falta: string) =>
  `obsidian-guard: Gemini (agy) solo puede trabajar con la bóveda si se lanza con sus restricciones: ${falta}. ` +
  `Lánzalo así: agy -p "<prompt>" --mode accept-edits --sandbox --settings ${AJUSTES_AGY} [--model …]. ` +
  `La guardia genera ese archivo con las reglas de gemini-settings.json más el bloqueo de lectura y escritura de las ` +
  'carpetas privadas de la bóveda y del diario, y el sandbox de agy las aplica también a su terminal.'
const AISLAMIENTO =
  'obsidian-guard: en una bóveda de Obsidian no se lanzan subagentes aislados (worktree o remoto) ni se crean worktrees: ' +
  'tendrían una copia de toda la bóveda fuera de esta guardia. Lanza el subagente sin aislamiento.'
const gitConContenido = (sub: string) =>
  `obsidian-guard: «git ${sub}» mostraría contenido de toda la bóveda, incluidas las carpetas privadas. ` +
  'Limítalo con «-- <carpeta permitida>», usa --stat o --name-only, o lee los archivos permitidos directamente.'

const BUSQUEDA_GLOBAL =
  'obsidian-guard: esa búsqueda recorre todo el disco, incluida la bóveda de Obsidian, que es privada salvo ' +
  'las carpetas que lista su AGENTS.md. Busca en una carpeta concreta (con mdfind, usa -onlyin).'
export const ERROR =
  'obsidian-guard: no se pudo revisar esta acción y se bloquea por seguridad. Avísale al usuario.'

class Bloqueo extends Error {}

export const norma = (texto: string) => texto.normalize('NFC').toLowerCase().replace(/ß/g, 'ss')

const escaparRegex = (texto: string) => texto.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

const recortar = (texto: string, caracteres: string, lados: 'ambos' | 'derecha' = 'ambos') => {
  let inicio = 0
  let fin = texto.length
  if (lados === 'ambos') while (inicio < fin && caracteres.includes(texto.charAt(inicio))) inicio++
  while (fin > inicio && caracteres.includes(texto.charAt(fin - 1))) fin--
  return texto.slice(inicio, fin)
}

export function normpath(ruta: string): string {
  if (!ruta) return '.'
  const inicial = ruta.startsWith('/') ? (ruta.startsWith('//') && !ruta.startsWith('///') ? 2 : 1) : 0
  const partes: string[] = []
  for (const parte of ruta.split('/')) {
    if (!parte || parte === '.') continue
    if (parte !== '..' || (!inicial && !partes.length) || partes[partes.length - 1] === '..') partes.push(parte)
    else if (partes.length) partes.pop()
  }
  const resultado = '/'.repeat(inicial) + partes.join('/')
  return resultado || '.'
}

export const unir = (base: string, ruta: string) =>
  ruta.startsWith('/') ? ruta : !base || base.endsWith('/') ? base + ruta : `${base}/${ruta}`

export function carpetaDe(ruta: string): string {
  const corte = ruta.lastIndexOf('/') + 1
  const cabeza = ruta.slice(0, corte)
  return cabeza && cabeza !== '/'.repeat(cabeza.length) ? cabeza.replace(/\/+$/, '') : cabeza
}

const nombreDe = (ruta: string) => ruta.slice(ruta.lastIndexOf('/') + 1)

export function expandirHome(ruta: string, home: string): string {
  if (!ruta.startsWith('~')) return ruta
  const corte = ruta.indexOf('/', 1) < 0 ? ruta.length : ruta.indexOf('/', 1)
  if (corte !== 1) return ruta
  return home.replace(/\/+$/, '') + ruta.slice(corte) || '/'
}

export function parsearPermitidas(contenido: string, diario: string): Permitida[] {
  const permitidas: Permitida[] = []
  let dentro = false
  for (const linea of contenido.split(/\r\n|[\n\r\v\f\x1c\x1d\x1e\x85\u2028\u2029]/)) {
    if (!dentro) {
      dentro = norma(linea).includes(MARCA_LISTA)
      continue
    }
    if (!linea.trim()) continue
    const coincide = /^\s+[-*]\s+(.+?)\s*$/.exec(linea)
    if (!coincide?.[1]) break
    const original = recortar(recortar(coincide[1].trim(), '`').trim(), '/')
    const partes = norma(original).split('/')
    if (!original || partes[0] === norma(diario) || partes.includes('..') || partes.includes('.')) continue
    permitidas.push([original, partes.join('/')])
  }
  return permitidas
}

export function tokensDe(comando: string): string[] {
  const ESPACIOS = ' \t\r\n'
  const PUNTUACION = '();<>|&'
  const COMILLAS = `'"`
  const tokens: string[] = []
  const pendientes: string[] = []
  let pos = 0
  let estado: string | null = ' '
  const leerCaracter = () => {
    if (pendientes.length) return pendientes.pop() ?? ''
    return pos < comando.length ? comando.charAt(pos++) : ''
  }
  const saltarLinea = () => {
    const fin = comando.indexOf('\n', pos)
    pos = fin < 0 ? comando.length : fin + 1
  }

  for (;;) {
    let token = ''
    let citado = false
    let escapadoDesde = ' '
    for (;;) {
      const c = leerCaracter()
      if (estado === null) {
        token = ''
        break
      } else if (estado === ' ') {
        if (!c) {
          estado = null
          break
        } else if (ESPACIOS.includes(c)) {
          if (token || citado) break
        } else if (c === '#') {
          saltarLinea()
        } else if (c === '\\') {
          escapadoDesde = 'a'
          estado = c
        } else if (PUNTUACION.includes(c)) {
          token = c
          estado = 'c'
        } else if (COMILLAS.includes(c)) {
          estado = c
        } else {
          token = c
          estado = 'a'
        }
      } else if (COMILLAS.includes(estado)) {
        citado = true
        if (!c) throw new Error('falta cerrar una comilla')
        if (c === estado) estado = 'a'
        else if (c === '\\' && estado === '"') {
          escapadoDesde = estado
          estado = c
        } else token += c
      } else if (estado === '\\') {
        if (!c) throw new Error('falta el carácter escapado')
        if (COMILLAS.includes(escapadoDesde) && c !== estado && c !== escapadoDesde) token += estado
        token += c
        estado = escapadoDesde
      } else {
        if (!c) {
          estado = null
          break
        } else if (ESPACIOS.includes(c)) {
          estado = ' '
          if (token || citado) break
        } else if (c === '#') {
          saltarLinea()
          estado = ' '
          if (token || citado) break
        } else if (estado === 'c') {
          if (PUNTUACION.includes(c)) token += c
          else {
            if (!ESPACIOS.includes(c)) pendientes.push(c)
            estado = ' '
            break
          }
        } else if (COMILLAS.includes(c)) {
          estado = c
        } else if (c === '\\') {
          escapadoDesde = 'a'
          estado = c
        } else if (!PUNTUACION.includes(c)) {
          token += c
        } else {
          pendientes.push(c)
          estado = ' '
          if (token || citado) break
        }
      }
    }
    if (!citado && token === '') return tokens
    tokens.push(token)
  }
}

const tokensSeguros = (comando: string) => {
  try {
    return tokensDe(comando)
  } catch {
    return comando.split(/\s+/).filter(Boolean)
  }
}

export function segmentosDe(tokens: string[]): string[][] {
  const segmentos: string[][] = []
  let actual: string[] = []
  for (const t of tokens) {
    if (t && [...t].every(c => OPERADORES.includes(c))) {
      if (actual.length) segmentos.push(actual)
      actual = []
    } else actual.push(t)
  }
  if (actual.length) segmentos.push(actual)
  return segmentos
}

function programaDe(segmento: string[]): [string, number] {
  for (const [i, palabra] of segmento.entries()) {
    if (/^[A-Za-z_][A-Za-z0-9_]*=/.test(palabra)) continue
    const nombre = nombreDe(palabra)
    if (ENVOLTORIOS.has(nombre) || palabra.startsWith('-')) continue
    return [nombre, i]
  }
  return ['', segmento.length]
}

function esRecursivo(programa: string, argumentos: string[]): boolean {
  if (RECURSIVOS.has(programa)) return true
  if (CON_BANDERA_RECURSIVA.has(programa))
    return argumentos.some(a => a === '--recursive' || (a.startsWith('-') && !a.startsWith('--') && /[rR]/.test(a.slice(1))))
  return false
}

export function prefijoLiteral(patron: string): [string, boolean] {
  const partes: string[] = []
  for (const parte of patron.split('/')) {
    if (/[*?[{]/.test(parte)) return [partes.join('/'), true]
    partes.push(parte)
  }
  return [partes.join('/'), false]
}

function patronARegex(patron: string): RegExp {
  let regex = ''
  let i = 0
  while (i < patron.length) {
    const c = patron.charAt(i++)
    if (c === '*') regex += '.*'
    else if (c === '?') regex += '.'
    else if (c === '[') {
      let j = i
      if (patron.charAt(j) === '!') j++
      if (patron.charAt(j) === ']') j++
      while (j < patron.length && patron.charAt(j) !== ']') j++
      if (j >= patron.length) regex += '\\['
      else {
        let clase = patron.slice(i, j).replace(/\\/g, '\\\\')
        i = j + 1
        if (clase.startsWith('!')) clase = '^' + clase.slice(1)
        else if (clase.startsWith('^')) clase = '\\' + clase
        regex += `[${clase}]`
      }
    } else regex += escaparRegex(c)
  }
  return new RegExp(`^(?:${regex})$`, 's')
}

const tieneComodin = (texto: string) => /[*?[]/.test(texto)

async function expandir(sis: Sistema, patron: string, soloCarpetas = false): Promise<string[]> {
  const carpeta = carpetaDe(patron)
  const nombre = nombreDe(patron)
  if (!tieneComodin(patron)) {
    if (soloCarpetas) return (await sis.esCarpeta(patron)) ? [patron] : []
    return (nombre ? await sis.existe(patron) : await sis.esCarpeta(carpeta)) ? [patron] : []
  }
  const carpetas = carpeta && carpeta !== patron && tieneComodin(carpeta) ? await expandir(sis, carpeta, true) : [carpeta]
  const resultado: string[] = []
  for (const c of carpetas) {
    if (tieneComodin(nombre)) {
      const regex = patronARegex(nombre)
      for (const entrada of await sis.listar(c || '.')) {
        if (soloCarpetas && !entrada.isDir) continue
        if (entrada.name.startsWith('.') && !nombre.startsWith('.')) continue
        if (regex.test(entrada.name)) resultado.push(unir(c, entrada.name))
      }
    } else {
      const ruta = unir(c, nombre)
      if (!nombre ? await sis.esCarpeta(c) : await sis.existe(ruta))
        resultado.push(ruta)
    }
  }
  return resultado
}

export async function cargarBovedas(sis: Sistema, rutas: string[], diario: string): Promise<Boveda[]> {
  const bovedas: Boveda[] = []
  for (const ruta of rutas) {
    if (!(await sis.esCarpeta(ruta))) continue
    const agentes = await sis.leer(unir(ruta, 'AGENTS.md'))
    bovedas.push({ ruta, real: await sis.rutaReal(ruta), permitidas: agentes ? parsearPermitidas(agentes, diario) : [] })
  }
  return bovedas
}

export async function revisar(r: Revision, herramienta: string, entrada: Record<string, unknown>): Promise<string | undefined> {
  const { sis, diario } = r
  const bovedas = await cargarBovedas(sis, r.bovedas, diario)
  if (!bovedas.length) return undefined
  const cwd = r.cwd
  const diarioNorma = norma(diario)

  const resolver = (texto: string, base: string) => {
    let t = texto.split('${HOME}').join(sis.home).split('$HOME').join(sis.home)
    if (t.startsWith('~')) t = expandirHome(t, sis.home)
    return t.startsWith('/') ? normpath(t) : normpath(unir(base, t))
  }

  const clasificarEn = (ruta: string, boveda: string, permitidas: Permitida[]): Tipo => {
    const rr = recortar(norma(ruta), '/', 'derecha') || '/'
    const b = recortar(norma(boveda), '/', 'derecha')
    if (rr === b) return 'raiz'
    if (rr === '/' || b.startsWith(rr + '/')) return 'ancestro_externo'
    if (!rr.startsWith(b + '/')) return 'fuera'
    const rel = rr.slice(b.length + 1)
    if (rel.split('/')[0] === diarioNorma) return 'diario'
    if (ARCHIVOS_RAIZ.has(rel)) return 'permitido'
    if (OBSIDIAN_PRIVADOS.has(rel)) return 'bloqueado'
    for (const [, carpeta] of permitidas) if (rel === carpeta || rel.startsWith(carpeta + '/')) return 'permitido'
    for (const [, carpeta] of permitidas) if (carpeta.startsWith(rel + '/')) return 'ancestro_interno'
    return 'bloqueado'
  }

  const clasificar = async (ruta: string): Promise<[Tipo, Boveda | undefined]> => {
    let peor: Tipo = 'fuera'
    let donde: Boveda | undefined
    const variantes = new Set([normpath(ruta), await sis.rutaReal(ruta)])
    for (const boveda of bovedas) {
      for (const b of new Set([boveda.ruta, boveda.real])) {
        for (const v of variantes) {
          const c = clasificarEn(v, b, boveda.permitidas)
          if (ORDEN[c] > ORDEN[peor]) {
            peor = c
            donde = boveda
          }
        }
      }
    }
    return [peor, donde]
  }

  const mensaje = (tipo: Tipo, mostrado: string, boveda: Boveda | undefined) => {
    const lista = boveda?.permitidas.map(([original]) => original).join(', ') || 'ninguna'
    if (tipo === 'diario')
      return `obsidian-guard: «${mostrado}» es el diario del usuario (${diario}) y es privado siempre, aunque te lo pida. No intentes entrar por otro camino.`
    if (tipo === 'bloqueado')
      return `obsidian-guard: «${mostrado}» está fuera de las carpetas a las que puedes entrar en la bóveda de Obsidian. No lo leas, no lo listes ni lo busques por otro camino. Si necesitas algo de ahí, pídeselo al usuario. Carpetas permitidas: ${lista}.`
    if (tipo === 'raiz' || tipo === 'ancestro_interno')
      return `obsidian-guard: listar, buscar o trabajar en «${mostrado}» recorrería carpetas privadas de la bóveda. Apunta directo a una carpeta permitida; para correr un comando o un script ahí, primero haz cd a ella. Carpetas permitidas: ${lista}.`
    return `obsidian-guard: un listado o una búsqueda recursiva en «${mostrado}» entraría a la bóveda de Obsidian (${boveda?.ruta ?? ''}), que es privada salvo las carpetas que lista su AGENTS.md. Busca en una carpeta más concreta.`
  }

  const exigir = (tipo: Tipo, mostrado: string, boveda: Boveda | undefined, permitidos: Tipo[]) => {
    if (!permitidos.includes(tipo)) throw new Bloqueo(mensaje(tipo, mostrado, boveda))
  }

  const revisarArchivo = async (ruta: unknown) => {
    if (typeof ruta !== 'string' || !ruta) return
    const [tipo, boveda] = await clasificar(resolver(ruta, cwd))
    exigir(tipo, ruta, boveda, ['fuera', 'permitido', 'ancestro_externo'])
  }

  const revisarGlob = async () => {
    const mostrado = typeof entrada.path === 'string' && entrada.path ? entrada.path : cwd
    const base = resolver(mostrado, cwd)
    const [prefijo, comodin] = prefijoLiteral(typeof entrada.pattern === 'string' ? entrada.pattern : '')
    const [tipo, boveda] = await clasificar(prefijo ? resolver(prefijo, base) : base)
    if (tipo === 'ancestro_externo' && !comodin) return
    exigir(tipo, prefijo || mostrado, boveda, ['fuera', 'permitido'])
  }

  const revisarGrep = async () => {
    const mostrado = typeof entrada.path === 'string' && entrada.path ? entrada.path : cwd
    const base = resolver(mostrado, cwd)
    const [tipo, boveda] = await clasificar(base)
    if (tipo === 'fuera' || tipo === 'permitido') return
    const filtro = typeof entrada.glob === 'string' ? entrada.glob : ''
    if (tipo !== 'diario' && tipo !== 'bloqueado' && filtro) {
      const [prefijo] = prefijoLiteral(filtro)
      if (prefijo) {
        const [tipoFiltro, bovedaFiltro] = await clasificar(resolver(prefijo, base))
        exigir(tipoFiltro, prefijo, bovedaFiltro, ['fuera', 'permitido'])
        return
      }
    }
    exigir(tipo, mostrado, boveda, ['fuera', 'permitido'])
  }

  const revisarGenerico = async (valor: unknown): Promise<void> => {
    if (Array.isArray(valor)) {
      for (const v of valor) await revisarGenerico(v)
    } else if (valor && typeof valor === 'object') {
      for (const v of Object.values(valor)) await revisarGenerico(v)
    } else if (typeof valor === 'string' && /^[/~]/.test(valor) && !valor.includes('\n') && [...valor].length < 1024) {
      const [tipo, boveda] = await clasificar(resolver(valor, cwd))
      exigir(tipo, valor, boveda, ['fuera', 'permitido', 'ancestro_externo'])
    }
  }

  const rutasDe = async (texto: string, base: string): Promise<[string, string][]> => {
    if (!texto || texto.startsWith('-')) return []
    const ruta = resolver(texto, base)
    if (tieneComodin(texto)) {
      const resultado: [string, string][] = (await expandir(sis, ruta)).slice(0, 500).map(c => [c, texto])
      const [tipoBase] = await clasificar(base)
      if (texto.includes('/') || (resultado.length && (tipoBase === 'raiz' || tipoBase === 'ancestro_interno'))) {
        const [prefijo] = prefijoLiteral(texto)
        resultado.push([prefijo ? resolver(prefijo, base) : base, prefijo || base])
      }
      return resultado
    }
    const absoluta = /^(?:\/|~|\$HOME|\$\{HOME\})/.test(texto)
    if (absoluta || (await sis.existe(ruta)) || (texto.includes('/') && (await sis.existe(carpetaDe(ruta)))))
      return [[ruta, texto]]
    return []
  }

  const revisarRutaBash = async (ruta: string, mostrado: string, programa: string, argumentos: string[]) => {
    const [tipo, boveda] = await clasificar(ruta)
    if (tipo === 'ancestro_externo') {
      if (esRecursivo(programa, argumentos)) exigir(tipo, mostrado, boveda, ['fuera', 'permitido'])
      return
    }
    exigir(tipo, mostrado, boveda, ['fuera', 'permitido'])
  }

  const ancestroExistente = async (ruta: string) => {
    let actual = ruta
    while (actual && !(await sis.existe(actual))) {
      const siguiente = carpetaDe(actual)
      if (siguiente === actual) break
      actual = siguiente
    }
    return actual
  }

  const revisarTextoLibre = async (comando: string, destinosCd: Set<string>) => {
    let enBoveda = false
    for (const coincidencia of comando.matchAll(PATRON_RUTA)) {
      const texto = recortar(coincidencia[0], '.:', 'derecha')
      if ([...texto].length < 2) continue
      const ruta = resolver(texto, cwd)
      let tipo: Tipo
      let boveda: Boveda | undefined
      if (await sis.existe(ruta)) {
        ;[tipo, boveda] = await clasificar(ruta)
        if ((tipo === 'raiz' || tipo === 'ancestro_interno') && destinosCd.has(norma(ruta))) {
          enBoveda = true
          continue
        }
        exigir(tipo, texto, boveda, ['fuera', 'permitido', 'ancestro_externo'])
      } else {
        ;[tipo, boveda] = await clasificar(await ancestroExistente(ruta))
        exigir(tipo, texto, boveda, ['fuera', 'permitido', 'ancestro_externo', 'raiz', 'ancestro_interno'])
      }
      if (tipo !== 'fuera' && tipo !== 'ancestro_externo') enBoveda = true
    }
    return enBoveda
  }

  const revisarComponentes = async (texto: string, bases: string[]) => {
    const vistos = new Set<string>()
    for (const base of bases) {
      let actual = base
      while (!vistos.has(actual)) {
        vistos.add(actual)
        const [tipo] = await clasificar(actual)
        if (tipo === 'fuera' || tipo === 'ancestro_externo') break
        for (const hijo of await sis.listar(actual)) {
          const [tipoHijo, boveda] = await clasificar(unir(actual, hijo.name))
          if (tipoHijo !== 'bloqueado' && tipoHijo !== 'diario') continue
          if (new RegExp(`(?:^|[\\s'"(=/:@])${escaparRegex(norma(hijo.name))}/`).test(texto))
            throw new Bloqueo(mensaje(tipoHijo, hijo.name, boveda))
        }
        if (tipo === 'raiz') break
        actual = carpetaDe(actual)
      }
    }
  }

  const revisarGit = async (argumentos: string[], base: string) => {
    let i = 0
    while (i < argumentos.length) {
      const a = argumentos[i] ?? ''
      if (a === '-C' || a === '-c') i += 2
      else if (a.startsWith('-')) i++
      else break
    }
    const sub = argumentos[i] ?? ''
    const resto = argumentos.slice(i + 1)
    const muestra =
      GIT_CONTENIDO.has(sub) ||
      ((sub === 'log' || sub === 'reflog') && resto.some(esParche)) ||
      (sub === 'stash' && resto[0] === 'show' && resto.some(esParche))
    if (!muestra) return
    if (!GIT_SIN_RUTAS.has(sub) && resto.some(a => GIT_SOLO_NOMBRES.has(a)) && !resto.some(esParche)) return
    const separador = resto.indexOf('--')
    const rutas = separador < 0 ? [] : resto.slice(separador + 1)
    if (GIT_SIN_RUTAS.has(sub) || !rutas.length) throw new Bloqueo(gitConContenido(sub))
    for (const ruta of rutas) {
      if (tieneComodin(ruta) || ruta.startsWith(':')) throw new Bloqueo(gitConContenido(sub))
      const [tipo, boveda] = await clasificar(resolver(ruta, base))
      exigir(tipo, ruta, boveda, ['fuera', 'permitido'])
    }
  }

  const sesionEnBoveda = async () => {
    const [tipo] = await clasificar(cwd)
    return tipo !== 'fuera' && tipo !== 'ancestro_externo'
  }

  const rutasPrivadas = async () => {
    const lectura = new Set<string>()
    const escritura = new Set<string>()
    const agregar = async (destino: Set<string>, ruta: string) => {
      destino.add(ruta)
      destino.add(await sis.rutaReal(ruta))
    }
    const recorrer = async (carpeta: string) => {
      for (const hijo of await sis.listar(carpeta)) {
        const ruta = unir(carpeta, hijo.name)
        const [tipo] = await clasificar(ruta)
        if (tipo === 'ancestro_interno' && hijo.isDir) await recorrer(ruta)
        else if (tipo !== 'permitido') await agregar(lectura, ruta)
      }
    }
    for (const boveda of bovedas) {
      await recorrer(boveda.ruta)
      for (const archivo of OBSIDIAN_PRIVADOS) await agregar(lectura, unir(boveda.ruta, archivo))
      for (const hijo of await sis.listar(boveda.ruta))
        if (ARCHIVOS_RAIZ.has(norma(hijo.name))) await agregar(escritura, unir(boveda.ruta, hijo.name))
      for (const archivo of ['AGENTS.md', 'CLAUDE.md']) await agregar(escritura, unir(boveda.ruta, archivo))
    }
    const permitidas = new Set<string>()
    for (const boveda of bovedas) {
      for (const [original] of boveda.permitidas) await agregar(permitidas, unir(boveda.ruta, recortar(original, '/')))
    }
    const raiz = new Set<string>()
    for (const boveda of bovedas) for (const archivo of ['AGENTS.md', 'CLAUDE.md']) await agregar(raiz, unir(boveda.ruta, archivo))
    return {
      lectura: [...lectura].sort(),
      escritura: [...new Set([...lectura, ...escritura])].sort(),
      permitidas: [...permitidas].sort(),
      raiz: [...raiz].sort(),
    }
  }

  const prepararAgy = async (argumentos: string[], base: string) => {
    const valor = (flag: string) => {
      const i = argumentos.findIndex(a => a === flag || a.startsWith(`${flag}=`))
      if (i < 0) return undefined
      const a = argumentos[i] ?? ''
      return a.includes('=') ? a.slice(a.indexOf('=') + 1) : argumentos[i + 1]
    }
    if (!argumentos.some(a => ['-p', '--print', '--prompt'].includes(a) || a.startsWith('--print=') || a.startsWith('--prompt=')))
      throw new Bloqueo(agyMalLanzado('solo en modo no interactivo (-p)'))
    const prohibido = argumentos.find(a => FLAGS_AGY_PROHIBIDOS.has(a.split('=')[0] ?? ''))
    if (prohibido) throw new Bloqueo(agyMalLanzado(`sin ${prohibido}`))
    if (!argumentos.includes('--sandbox')) throw new Bloqueo(agyMalLanzado('falta --sandbox'))
    if (!MODOS_AGY.has(valor('--mode') ?? '')) throw new Bloqueo(agyMalLanzado('falta --mode accept-edits (o plan)'))
    const ajustes = valor('--settings')
    const destino = resolver(AJUSTES_AGY, base)
    if (!ajustes || resolver(ajustes, base) !== destino) throw new Bloqueo(agyMalLanzado(`falta --settings ${AJUSTES_AGY}`))
    let ajustesBase: Record<string, unknown> = {}
    const textoBase = await sis.leer(resolver(AJUSTES_AGY_BASE, base))
    if (textoBase) ajustesBase = JSON.parse(textoBase) as Record<string, unknown>
    const permisos = (ajustesBase.permissions ?? {}) as Record<string, unknown>
    const negados = Array.isArray(permisos.deny) ? (permisos.deny as string[]) : []
    const permitidos = Array.isArray(permisos.allow) ? (permisos.allow as string[]) : []
    const { lectura, escritura, permitidas, raiz } = await rutasPrivadas()
    const reglas = [...lectura.map(r => `read_file(${r})`), ...escritura.map(r => `write_file(${r})`)]
    const acceso = [
      ...permitidas.flatMap(r => [`read_file(${r})`, `write_file(${r})`]),
      ...raiz.map(r => `read_file(${r})`),
    ]
    const ajustesFinales = {
      ...ajustesBase,
      permissions: { ...permisos, allow: [...permitidos, ...acceso], deny: [...negados, ...reglas] },
    }
    await sis.escribir(destino, `${JSON.stringify(ajustesFinales, null, 2)}\n`)
  }

  const agenteAlcanzaBoveda = async (argumentos: string[], base: string, mencionaBoveda: boolean) => {
    if (mencionaBoveda || (await sesionEnBoveda()) || (await clasificar(base))[0] !== 'fuera') return true
    for (const argumento of argumentos)
      for (const [ruta] of await rutasDe(argumento, base)) if ((await clasificar(ruta))[0] !== 'fuera') return true
    return false
  }

  const revisarBash = async (comando: string) => {
    const texto = norma(comando)
    const mencionaBoveda = bovedas.some(b => texto.includes(norma(b.ruta)) || texto.includes(norma(b.real)))
    let base = cwd
    const destinosCd = new Set<string>()
    const basesBoveda: string[] = []
    for (const segmento of segmentosDe(tokensSeguros(comando.replace(/\n/g, ' ; ')))) {
      const [programa, indice] = programaDe(segmento)
      const argumentos = segmento.slice(indice + 1)
      const esAgente =
        AGENTES_EXTERNOS.has(programa) || (programa === 'claude' && argumentos.some(a => a === '-p' || a === '--print'))
      if (esAgente && (await agenteAlcanzaBoveda(argumentos, base, mencionaBoveda))) {
        if (programa !== 'agy') throw new Bloqueo(agenteExterno(programa))
        await prepararAgy(argumentos, base)
      }
      const [tipoBase, bovedaBase] = await clasificar(base)
      if (tipoBase !== 'fuera' && tipoBase !== 'ancestro_externo') basesBoveda.push(base)
      if (programa === 'git' && tipoBase !== 'fuera' && tipoBase !== 'ancestro_externo') await revisarGit(argumentos, base)
      if (programa === 'cd' || programa === 'pushd') {
        const destino = argumentos.find(a => !a.startsWith('-')) ?? '~'
        const ruta = resolver(destino, base)
        const [tipo, boveda] = await clasificar(ruta)
        exigir(tipo, destino, boveda, ['fuera', 'permitido', 'ancestro_externo', 'raiz', 'ancestro_interno'])
        destinosCd.add(norma(ruta))
        base = ruta
        continue
      }
      let hayRuta = false
      for (const [i, palabra] of segmento.entries()) {
        if (i === indice) continue
        const candidatos = palabra.includes('=') ? [palabra, palabra.slice(palabra.indexOf('=') + 1)] : [palabra]
        for (const candidato of candidatos) {
          for (const [ruta, mostrado] of await rutasDe(candidato, base)) {
            hayRuta = true
            await revisarRutaBash(ruta, mostrado, programa, argumentos)
          }
        }
      }
      if (INTERPRETES.has(programa)) exigir(tipoBase, base, bovedaBase, ['fuera', 'permitido', 'ancestro_externo'])
      if (programa === 'locate' || (programa === 'mdfind' && !argumentos.includes('-onlyin'))) throw new Bloqueo(BUSQUEDA_GLOBAL)
      const usaActual =
        USAN_CARPETA_ACTUAL.has(programa) || (['grep', 'egrep', 'fgrep'].includes(programa) && esRecursivo(programa, argumentos))
      if (usaActual && !hayRuta) {
        if (tipoBase === 'ancestro_externo') {
          if (esRecursivo(programa, argumentos)) exigir(tipoBase, base, bovedaBase, ['fuera', 'permitido'])
        } else exigir(tipoBase, base, bovedaBase, ['fuera', 'permitido', 'ancestro_externo'])
      }
    }
    if (basesBoveda.length) basesBoveda.push(cwd)
    const enBoveda = (await revisarTextoLibre(comando, destinosCd)) || basesBoveda.length > 0 || mencionaBoveda
    if (enBoveda) {
      if (new RegExp(`(?<![\\p{L}\\p{N}_-])${escaparRegex(diarioNorma)}(?![\\p{L}\\p{N}_-])`, 'u').test(texto))
        throw new Bloqueo(mensaje('diario', diario, bovedas[0]))
      let textoInterno = texto
      for (const coincidencia of comando.matchAll(PATRON_RUTA)) {
        const inicio = coincidencia.index ?? 0
        if (!/^(?:~|\$)/.test(coincidencia[0]) && inicio > 0 && !/[\s'"=(:@]/.test(comando[inicio - 1] ?? '')) continue
        const [tipo] = await clasificar(resolver(recortar(coincidencia[0], '.:', 'derecha'), cwd))
        if (tipo === 'fuera') textoInterno = textoInterno.split(norma(coincidencia[0])).join(' ')
      }
      await revisarComponentes(textoInterno, basesBoveda.length ? basesBoveda : [cwd])
    }
  }

  const esShell =
    herramienta === 'Bash' || herramienta === 'PowerShell' || (herramienta === 'Monitor' && typeof entrada.command === 'string')
  const aislado = (herramienta === 'Agent' || herramienta === 'Task') && typeof entrada.isolation === 'string' && entrada.isolation !== ''

  try {
    if (esShell) await revisarBash(String(entrada.command ?? ''))
    else if ((aislado || herramienta === 'EnterWorktree') && (await clasificar(cwd))[0] !== 'fuera') throw new Bloqueo(AISLAMIENTO)
    else if (herramienta === 'Read' || herramienta === 'Write' || herramienta === 'Edit') await revisarArchivo(entrada.file_path)
    else if (herramienta === 'NotebookEdit') await revisarArchivo(entrada.notebook_path)
    else if (herramienta === 'Glob') await revisarGlob()
    else if (herramienta === 'Grep') await revisarGrep()
    else await revisarGenerico(Object.fromEntries(Object.entries(entrada).filter(([k]) => !CAMPOS_DEL_MOTOR.has(k))))
    return undefined
  } catch (error) {
    return error instanceof Bloqueo ? error.message : ERROR
  }
}
