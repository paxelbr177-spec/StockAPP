// Service worker mínimo para que StockAPP sea instalable (PWA).
// Estrategia network-first: siempre intenta la red; si falla, usa caché.
// Así nunca queda contenido viejo mientras desarrollás.
const CACHE = 'stockapp-v1'

self.addEventListener('install', (e) => {
  self.skipWaiting()
})

self.addEventListener('activate', (e) => {
  e.waitUntil(self.clients.claim())
})

self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return
  e.respondWith(
    fetch(e.request)
      .then((res) => {
        const copia = res.clone()
        caches.open(CACHE).then((c) => c.put(e.request, copia)).catch(() => {})
        return res
      })
      .catch(() => caches.match(e.request))
  )
})
