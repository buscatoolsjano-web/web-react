#!/usr/bin/env node
/**
 * ¿Carga cada pantalla del build de producción? (2026-12-01)
 *
 * Por qué existe: el 2026-12-01 el listado de Cotizaciones se cayó en
 * producción («Cannot read properties of undefined (reading 'cotizacion')»)
 * con TODOS los tests en verde. No era un error del código fuente sino del
 * build: el reparto en bloques (`codeSplitting.groups` de vite.config.ts) armó
 * un ciclo entre dos bloques, y un módulo leía una constante de otro antes de
 * que estuviera evaluada. Eso sólo existe en `dist/`, nunca en los tests.
 *
 * Qué hace: por cada pantalla que la app carga a pedido (`import(\`./X.js\`)`
 * en los bloques), abre un proceso de Node NUEVO —como quien entra directo a
 * esa dirección— con un DOM de jsdom, evalúa primero lo que el arranque ya
 * trae (los imports estáticos de `index-*.js`, sin correr la app) y después
 * importa la pantalla. Si evaluar los módulos tira, la pantalla no carga.
 *
 * No renderiza ni pide datos: atrapa los errores de CARGA de módulos, que son
 * justo los que ningún test ve.
 *
 *   node scripts/verificar-build.mjs            # todas, sobre dist/
 *   node scripts/verificar-build.mjs --uno X.js # una sola (lo usa el propio script)
 */
import { spawn } from 'node:child_process'
import { readdirSync, readFileSync } from 'node:fs'
import { cpus } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ASSETS = resolve(fileURLToPath(new URL('..', import.meta.url)), 'dist', 'assets')

async function prepararDom() {
  const { JSDOM } = await import('jsdom')
  const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', {
    url: 'https://app.buscatools.com/',
    pretendToBeVisual: true,
  })
  const w = dom.window
  for (const clave of Object.getOwnPropertyNames(w)) {
    if (clave in globalThis) continue
    try {
      Object.defineProperty(globalThis, clave, {
        value: w[clave],
        configurable: true,
        writable: true,
      })
    } catch {
      // Alguna propiedad de jsdom no se deja copiar: no hace falta para evaluar módulos.
    }
  }
  for (const clave of [
    'window',
    'self',
    'document',
    'navigator',
    'location',
    'localStorage',
    'sessionStorage',
  ]) {
    Object.defineProperty(globalThis, clave, {
      value: clave === 'window' || clave === 'self' ? w : w[clave],
      configurable: true,
      writable: true,
    })
  }
  globalThis.matchMedia ??= () => ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
  })
  globalThis.IntersectionObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
}

/** El módulo que arranca la app: el `<script type="module">` de dist/index.html. */
function entrada() {
  const html = readFileSync(join(ASSETS, '..', 'index.html'), 'utf8')
  const m = html.match(/<script[^>]*type="module"[^>]*src="\/assets\/([^"]+\.js)"/)
  if (!m)
    throw new Error(
      `No encontré el script de arranque en dist/index.html. ¿Corriste npm run build?`,
    )
  return m[1]
}

/** Lo que el arranque evalúa antes de cualquier pantalla: los imports estáticos del index. */
function delArranque(index) {
  const codigo = readFileSync(join(ASSETS, index), 'utf8')
  return [...codigo.matchAll(/(?:from|import)\s*"\.\/([^"]+\.js)"/g)].map((m) => m[1])
}

/** Las pantallas que se cargan a pedido, en cualquier bloque. */
function pantallas() {
  const todas = new Set()
  for (const f of readdirSync(ASSETS)) {
    if (!f.endsWith('.js')) continue
    for (const m of readFileSync(join(ASSETS, f), 'utf8').matchAll(/import\(`\.\/([^`]+\.js)`\)/g))
      todas.add(m[1])
  }
  return [...todas].sort()
}

async function probarUna(archivo) {
  await prepararDom()
  for (const previo of delArranque(entrada()))
    await import(pathToFileURL(join(ASSETS, previo)).href)
  await import(pathToFileURL(join(ASSETS, archivo)).href)
}

function enProceso(archivo) {
  return new Promise((ok) => {
    const hijo = spawn(process.execPath, [fileURLToPath(import.meta.url), '--uno', archivo], {
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    let salida = ''
    hijo.stdout.on('data', (d) => (salida += d))
    hijo.stderr.on('data', (d) => (salida += d))
    // Un módulo puede dejar timers vivos (un keep-alive, un intervalo): si
    // evaluó sin tirar en 20 s y no terminó, lo damos por bueno.
    const reloj = setTimeout(() => hijo.kill(), 20_000)
    hijo.on('exit', (codigo, senal) => {
      clearTimeout(reloj)
      ok({ archivo, bien: codigo === 0 || senal === 'SIGTERM', salida })
    })
  })
}

async function todas() {
  const lista = pantallas()
  if (lista.length === 0) throw new Error('No encontré pantallas cargadas a pedido en dist/assets.')
  const fallas = []
  let i = 0
  const trabajador = async () => {
    while (i < lista.length) {
      const r = await enProceso(lista[i++])
      if (!r.bien) fallas.push(r)
    }
  }
  await Promise.all(Array.from({ length: Math.max(2, Math.min(8, cpus().length)) }, trabajador))

  if (fallas.length === 0) {
    console.log(`✓ Las ${lista.length} pantallas del build cargan.`)
    return
  }
  console.error(
    `✗ ${fallas.length} de ${lista.length} pantallas NO cargan en el build de producción:\n`,
  )
  for (const f of fallas) {
    const error =
      f.salida.split('\n').find((l) => /Error|error/.test(l)) ?? f.salida.trim().split('\n')[0]
    console.error(`  · ${f.archivo}\n      ${error}`)
  }
  console.error(
    '\nSuele ser un ciclo entre bloques del build: un módulo usa, al cargarse, algo de otro que todavía no se evaluó.',
  )
  process.exit(1)
}

const pos = process.argv.indexOf('--uno')
if (pos !== -1) {
  probarUna(process.argv[pos + 1]).then(
    () => process.exit(0),
    (e) => {
      console.error(e?.stack ?? String(e))
      process.exit(1)
    },
  )
} else {
  todas().catch((e) => {
    console.error(e?.stack ?? String(e))
    process.exit(1)
  })
}
