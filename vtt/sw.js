// Service worker do app (PWA): deixa o Omni instalável e abre a última versão vista quando a rede cai.
// Sempre tenta a rede primeiro (o servidor manda no-cache: mudanças aparecem na hora); a cópia guardada é só reserva.
// A sincronização (/api/) nunca passa pelo cache.
const CACHE = 'omni-v1';

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return;
  if (!/^\/(vtt|data|docs)\//.test(url.pathname)) return; // docs/: o livro de regras abre sem rede
  e.respondWith(fetch(e.request).then(r => {
    if (r.ok && r.type === 'basic') { const copia = r.clone(); caches.open(CACHE).then(c => c.put(e.request, copia)); }
    return r;
  }).catch(() => caches.match(e.request, { ignoreSearch: url.pathname.endsWith('.html') || url.pathname.endsWith('/') })
    .then(r => r || new Response('Sem conexão com o servidor da mesa.', { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' } }))));
});
