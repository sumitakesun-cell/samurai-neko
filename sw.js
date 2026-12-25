// 侍ねこ コレクション：オフラインで遊べるようにするサービスワーカー
// 作品の一覧は index.html から送られてくるので、新作を足してもここを直す必要はない。
// このファイルのしくみを変えたときだけ VER を上げる。
const VER = 'v1';
const APP = 'neko-app-' + VER;      // コレクション本体と作品
const FONT = 'neko-font-v1';        // Google Fonts（使った分だけためる）
const CORE = ['./', 'index.html', 'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(APP).then(c => c.addAll(CORE.map(u => new Request(u, {cache: 'reload'})))).then(() => self.skipWaiting()));
});

// 古いためものを消すときは、侍ねこの分（neko-）だけ消す。同じ sumitakesun-cell.github.io のほかのアプリの分は消さない
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => (k.startsWith('neko-app-') || k.startsWith('neko-font-')) && k !== APP && k !== FONT).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});

// ネットにつながっていれば新しいものを取り、ためておく。つながらなければためたものを使う。
// 転送（リダイレクト）された返事は、そのままだとページの表示に使えないので作り直す
function clean(res) {
  if (!res || !res.redirected) return res;
  return res.blob().then(b => new Response(b, {status: res.status, statusText: res.statusText, headers: res.headers}));
}
function timeout(ms) { return new Promise((_, ng) => setTimeout(() => ng(new Error('timeout')), ms)); }
async function fresh(req, key) {
  const c = await caches.open(APP);
  if (self.navigator && self.navigator.onLine === false) { const hit = await c.match(key, {ignoreSearch: true}); if (hit) return hit; }
  // no-cache：ブラウザの古い控えを使わず、変わったかどうかをサーバーに聞く
  const net = fetch(key, {cache: 'no-cache'}).then(clean).then(res => { if (res && res.ok) c.put(key, res.clone()); return res; });
  try {
    return await Promise.race([net, timeout(4000)]);
  } catch (err) {
    const hit = await c.match(key, {ignoreSearch: true});
    if (hit) { net.catch(() => {}); return hit; }
    return net;   // ためたものが無ければ、遅くてもネットを待つ
  }
}
// 画像などは、ためたものをすぐ使い、うらで新しくする。
async function quick(req, key) {
  const c = await caches.open(APP);
  const hit = await c.match(key, {ignoreSearch: true});
  const net = fetch(req).then(res => { if (res && res.ok) c.put(key, res.clone()); return res; });
  if (hit) { net.catch(() => {}); return hit; }
  return net;
}
async function font(req) {
  const c = await caches.open(FONT);
  const hit = await c.match(req);
  const net = fetch(req).then(res => { if (res && (res.ok || res.type === 'opaque')) c.put(req, res.clone()); return res; });
  if (hit) { if (req.url.includes('fonts.googleapis.com')) net.catch(() => {}); return hit; }
  return net;
}

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com') { e.respondWith(font(req)); return; }
  if (url.origin !== location.origin) return;
  url.hash = ''; url.search = '';
  const key = url.href;
  if (req.mode === 'navigate' || url.pathname.endsWith('.html') || url.pathname.endsWith('/')) e.respondWith(fresh(req, key));
  else e.respondWith(quick(req, key));
});

// index.html から「この作品たちをためて」と頼まれたら、全部取ってためる（変わっていなければ通信は少ない）。
self.addEventListener('message', e => {
  const d = e.data || {};
  if (d.type !== 'cache' || !Array.isArray(d.urls)) return;
  const port = e.ports && e.ports[0];
  e.waitUntil((async () => {
    const c = await caches.open(APP);
    let ok = 0;
    await Promise.all(d.urls.map(async u => {
      const key = new URL(u, self.registration.scope).href;
      try {
        const res = await clean(await fetch(key, {cache: 'no-cache'}));
        if (res.ok) { await c.put(key, res); ok++; return; }
      } catch (err) {}
      if (await c.match(key)) ok++;
    }));
    if (port) port.postMessage({ok, total: d.urls.length});
  })());
});
