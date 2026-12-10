import type { Register } from 'claude-code'
import { carpetaDe, ERROR, expandirHome, normpath, revisar, unir, type Sistema } from './guard'

export const register: Register = (on, options) => {
  const diario = typeof options?.diario === 'string' && options.diario ? options.diario : '50_journal'
  const bovedaFija = typeof options?.boveda === 'string' ? options.boveda : ''
  let ubicada: { raiz: string; bovedas: string[] } | undefined

  on('tool.call', async ($, e, next) => {
    const stat = (ruta: string) => $.fs.stat(ruta).catch(() => undefined)
    const esCarpeta = async (ruta: string) => (await stat(ruta))?.kind === 'dir'

    let home: string
    try {
      home = (await $.env.get('HOME')) ?? ''
      const raiz = await $.session.root()
      if (ubicada?.raiz !== raiz) {
        let bovedas: string[] = []
        if (bovedaFija) bovedas = [normpath(expandirHome(bovedaFija, home))]
        else {
          for (let actual = raiz; ; actual = carpetaDe(actual)) {
            if (await esCarpeta(unir(actual, '.obsidian'))) {
              bovedas = [actual]
              break
            }
            if (carpetaDe(actual) === actual) break
          }
        }
        ubicada = { raiz, bovedas }
      }
    } catch {
      return { deny: ERROR }
    }
    if (!ubicada.bovedas.length) return next(e)

    const sis: Sistema = {
      home,
      existe: async ruta => (await stat(ruta)) !== undefined,
      esCarpeta,
      rutaReal: async function rutaReal(ruta: string): Promise<string> {
        const real = (await $.fs.stat(ruta, { resolve: true }).catch(() => undefined))?.realPath
        if (real) return real
        const padre = carpetaDe(ruta)
        if (!padre || padre === ruta) return ruta
        return unir(await rutaReal(padre), ruta.slice(ruta.lastIndexOf('/') + 1))
      },
      listar: async ruta => {
        const entradas = await $.fs.list(ruta).catch(() => [])
        return Promise.all(
          entradas.map(async entrada => ({
            name: entrada.name,
            isDir: entrada.kind === 'dir' || (entrada.isLink && (await esCarpeta(unir(ruta, entrada.name)))),
          })),
        )
      },
      leer: ruta => $.fs.read(ruta).catch(() => undefined),
      escribir: async (ruta, texto) => {
        await $.fs.write(ruta, texto)
      },
    }

    let motivo: string | undefined
    try {
      motivo = await revisar(
        { sis, cwd: await $.session.cwd(), bovedas: ubicada.bovedas, diario },
        e.tool,
        e as unknown as Record<string, unknown>,
      )
    } catch {
      motivo = ERROR
    }
    return motivo ? { deny: motivo } : next(e)
  }).catch(($, e, next) => (next.called ? next(e) : { deny: ERROR }))
}
