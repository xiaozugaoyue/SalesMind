// Service Worker for SalesMind PWA
const CACHE = 'salesmind-v1'

self.addEventListener('install', (e) => {
  self.skipWaiting()
})

self.addEventListener('activate', (e) => {
  e.waitUntil(clients.claim())
})

self.addEventListener('fetch', (e) => {
  // Network-first for API calls, cache for static assets
  if (e.request.url.includes('/api/')) {
    return // Don't cache API calls
  }
  e.respondWith(
    fetch(e.request).catch(() => caches.match(e.request))
  )
})
