// Cache only our app shell and parking responses. Map tiles stay online-only.
const version = 'motopark-2-' + self.registration.scope
self.addEventListener('install', (e) => e.waitUntil(self.skipWaiting()))
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()))
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url)
  if (e.request.method !== 'GET' || !url.href.startsWith(self.registration.scope)) return
  e.respondWith(
    (async () => {
      const cache = await caches.open(version)
      try {
        const response = await fetch(e.request)
        if (response.ok) await cache.put(e.request, response.clone()).catch(() => {})
        return response.ok ? response : (await cache.match(e.request)) || response
      } catch {
        return (await cache.match(e.request)) || Response.error()
      }
    })(),
  )
})
