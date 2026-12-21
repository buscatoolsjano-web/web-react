/*
 * Service worker: guarda en el navegador el código de la app.
 *
 * Por qué existe: el sitio se sirve desde GitHub Pages, que manda TODO con
 * `cache-control: max-age=600`. Pasados diez minutos el navegador vuelve a
 * preguntar por cada archivo —uno por uno, ~250 ms cada uno— aunque no haya
 * cambiado nada. Y abrir una pantalla necesita una docena.
 *
 * Los archivos de `/assets/` llevan un hash en el nombre: si el contenido
 * cambia, cambia el nombre. Entonces un archivo guardado es válido PARA
 * SIEMPRE, y se puede servir desde acá sin preguntar.
 *
 * Todo lo demás —el HTML, los datos de Supabase, las fotos, el catálogo
 * público prerenderizado— NO pasa por acá: va a la red como siempre. Así un
 * deploy nuevo se ve en la siguiente carga, igual que sin service worker.
 *
 * Guardar se hace DESPUÉS, de a uno (2026-12). Antes cada archivo que faltaba
 * se escribía en el momento, todos a la vez, y además se recorría la caché
 * entera para podar. El navegador encola las lecturas detrás de esas
 * escrituras: tras cada deploy —todo falta— la primera pantalla tardaba
 * 7,5 s en vez de 1 s. Ahora lo que falta va a la red sin esperar a nadie, y
 * se guarda unos segundos más tarde, en fila, con una sola poda al final.
 */
const CACHE = 'assets-v1'
const MAXIMO = 600
const ESPERA_ANTES_DE_GUARDAR = 4000

/** url → copia de la respuesta, esperando a guardarse. */
const porGuardar = new Map()
let guardando = null

function guardarLuego() {
  if (guardando) return guardando
  guardando = (async () => {
    await new Promise((r) => setTimeout(r, ESPERA_ANTES_DE_GUARDAR))
    const cache = await caches.open(CACHE)
    while (porGuardar.size) {
      const [url, resp] = porGuardar.entries().next().value
      porGuardar.delete(url)
      try {
        await cache.put(url, resp)
      } catch {
        // Sin lugar o respuesta rota: se vuelve a pedir la próxima vez.
      }
    }
    // Cada deploy deja archivos viejos: se borran los más antiguos cuando se
    // pasa del tope, para no crecer sin fin.
    const claves = await cache.keys()
    for (const k of claves.slice(0, Math.max(0, claves.length - MAXIMO))) await cache.delete(k)
  })().finally(() => {
    guardando = null
    if (porGuardar.size) guardarLuego()
  })
  return guardando
}

self.addEventListener('install', () => self.skipWaiting())

self.addEventListener('activate', (e) => {
  e.waitUntil(
    (async () => {
      for (const nombre of await caches.keys()) if (nombre !== CACHE) await caches.delete(nombre)
      await self.clients.claim()
    })(),
  )
})

self.addEventListener('fetch', (e) => {
  const req = e.request
  if (req.method !== 'GET') return
  const url = new URL(req.url)
  if (url.origin !== self.location.origin || !url.pathname.startsWith('/assets/')) return

  e.respondWith(
    (async () => {
      const guardada = await caches.match(req, { cacheName: CACHE })
      if (guardada) return guardada
      const resp = await fetch(req)
      if (resp.ok && resp.type === 'basic') {
        porGuardar.set(req.url, resp.clone())
        e.waitUntil(guardarLuego())
      }
      return resp
    })(),
  )
})
