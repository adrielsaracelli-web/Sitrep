/* Guarda a "casca" do app no aparelho: abre na hora e sem sinal (os dados vêm da última cópia salva).
   Os dados da planilha NUNCA passam por aqui: o pedido ao script do Google vai direto à rede. */
const VERSAO = 'sitrep-v2';
const CASCA = ['./', 'index.html', 'app.js', 'config.js', 'manifest.webmanifest', 'acanto.webp', 'icones/icone-192.webp', 'icones/apple-touch-icon.png', 'icones/icone-512.webp'];
self.addEventListener('install', e => { e.waitUntil(caches.open(VERSAO).then(c => c.addAll(CASCA)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== VERSAO).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;   // script do Google e fontes: rede direta
  // rede primeiro (pega versão nova do app), cópia guardada se estiver sem sinal
  e.respondWith(fetch(e.request).then(r => { const c = r.clone(); caches.open(VERSAO).then(x => x.put(e.request, c)); return r; })
    .catch(() => caches.match(e.request).then(r => r || caches.match('index.html'))));
});
