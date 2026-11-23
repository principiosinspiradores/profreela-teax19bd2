// Service worker do ProFreela (PWA + Web Push).
// Portado do "Facilities B2B Convocação", com duas diferenças:
//  1. o backend do PocketBase vive em outro host (VITE_POCKETBASE_URL), então o
//     registro passa o origin em ?b= e o SW monta a URL absoluta do fallback;
//  2. nenhuma chave VAPID "de contingência" fica no código.
//
// Regra de ouro: NUNCA interceptar /api/, /backend/ nem o host do PocketBase.

const APP_VERSION = '1.0.0'
const CACHE_NAME = 'profreela-pwa-v' + APP_VERSION
const PRECACHE = ['/', '/index.html', '/manifest.json', '/favicon.svg']

// origem do backend, recebida no registro: /sw.js?b=https%3A%2F%2F...
let BACKEND_ORIGIN = ''
try {
  BACKEND_ORIGIN = new URL(self.location.href).searchParams.get('b') || ''
  BACKEND_ORIGIN = BACKEND_ORIGIN.replace(/\/+$/, '')
} catch (_) {}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(PRECACHE))
      .catch((err) => console.warn('[SW] precache parcial:', err)),
  )
  self.skipWaiting()
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k.startsWith('profreela-pwa-') && k !== CACHE_NAME)
            .map((k) => caches.delete(k)),
        ),
      ),
  )
  self.clients.claim()
})

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return
  let url
  try {
    url = new URL(event.request.url)
  } catch (_) {
    return
  }
  // API, realtime e qualquer host do PocketBase ficam fora do service worker.
  if (
    url.pathname.startsWith('/api/') ||
    url.pathname.startsWith('/backend/') ||
    url.pathname.includes('/realtime') ||
    url.origin.includes('goskip.dev') ||
    (BACKEND_ORIGIN && url.origin === BACKEND_ORIGIN)
  ) {
    return
  }
  if (url.origin !== self.location.origin) return

  const isHashedAsset = url.pathname.startsWith('/assets/') || /\.(js|css|mjs)$/i.test(url.pathname)

  event.respondWith(
    fetch(event.request, { cache: 'no-cache' })
      .then((res) => {
        if (res && res.status === 404 && isHashedAsset) {
          return caches
            .open(CACHE_NAME)
            .then((c) => c.delete(event.request))
            .then(() => res)
        }
        if (res && res.status === 200 && res.type === 'basic') {
          const copy = res.clone()
          caches
            .open(CACHE_NAME)
            .then((c) => c.put(event.request, copy))
            .catch(() => {})
        }
        return res
      })
      .catch(async () => {
        const hit = await caches.match(event.request)
        if (hit) return hit
        if (event.request.mode === 'navigate') {
          const fallback = await caches.match('/index.html')
          if (fallback) return fallback
        }
        return new Response('Offline: sem conexão.', {
          status: 503,
          headers: { 'Content-Type': 'text/plain; charset=utf-8' },
        })
      }),
  )
})

// ------------------------------- WEB PUSH -------------------------------
const FALLBACK = {
  title: 'ProFreela',
  body: 'Você tem uma atualização. Abra o app para conferir.',
  url: '/',
}
const FETCH_TIMEOUT_MS = 8000

function withTimeout(promise, ms) {
  return Promise.race([
    promise,
    new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), ms)),
  ])
}

async function fetchPendingNotification() {
  if (!BACKEND_ORIGIN) return null
  try {
    const sub = await self.registration.pushManager.getSubscription()
    if (!sub || !sub.endpoint) return null
    const res = await withTimeout(
      fetch(
        BACKEND_ORIGIN +
          '/backend/v1/push/pending-notification?endpoint=' +
          encodeURIComponent(sub.endpoint),
        { headers: { Accept: 'application/json' } },
      ),
      FETCH_TIMEOUT_MS,
    )
    if (!res.ok) return null
    const data = await res.json()
    return data && data.notification ? data.notification : null
  } catch (err) {
    console.warn('[SW] tickle sem resposta do backend:', err)
    return null
  }
}

self.addEventListener('push', (event) => {
  event.waitUntil(
    (async () => {
      let payload = null
      if (event.data) {
        try {
          payload = event.data.json()
        } catch (_) {
          const text = event.data.text()
          if (text && text.trim()) payload = { title: FALLBACK.title, body: text }
        }
      }
      if (!payload || !payload.title) {
        const pending = await fetchPendingNotification()
        if (pending) {
          payload = {
            title: pending.title,
            body: pending.body,
            url: pending.url || '/',
            tag: pending.tag || pending.id,
          }
        }
      }
      const title = (payload && payload.title) || FALLBACK.title
      const body = (payload && payload.body) || FALLBACK.body
      const targetUrl = (payload && payload.url) || FALLBACK.url
      return self.registration.showNotification(title, {
        body: body,
        icon: '/pwa-icon.svg',
        badge: '/pwa-icon.svg',
        tag: (payload && payload.tag) || 'profreela',
        data: { url: targetUrl, timestamp: Date.now() },
        vibrate: [100, 50, 100],
      })
    })(),
  )
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const target = (event.notification.data && event.notification.data.url) || '/'
  const absolute = new URL(target, self.location.origin).href
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      for (const client of list) {
        if ('focus' in client) {
          if (client.url === absolute) return client.focus()
          if ('navigate' in client) {
            client.navigate(absolute)
            return client.focus()
          }
        }
      }
      if (self.clients.openWindow) return self.clients.openWindow(absolute)
    }),
  )
})
