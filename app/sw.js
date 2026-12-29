const CACHE='sansu-modern-v1';
const ASSETS=['./','./index.html','./latest.html','./main.js','./core.js','./shelf.js','./book-index.js','./style.css','./manifest.webmanifest','./icon-192.png','./icon-512.png',/* PDFJS_ASSETS */];
self.addEventListener('install',e=>e.waitUntil(caches.open(CACHE).then(c=>c.addAll(ASSETS))));
self.addEventListener('message',e=>{if(e.data?.type==='SKIP_WAITING')self.skipWaiting()});
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('sansu-modern-')&&k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',e=>{if(e.request.method!=='GET'||new URL(e.request.url).origin!==self.location.origin)return;
 e.respondWith(caches.open(CACHE).then(async c=>{if(e.request.mode==='navigate'&&new URL(e.request.url).pathname===new URL('./latest.html',self.registration.scope).pathname){try{const response=await fetch(e.request,{cache:'no-cache'});if(response.ok)return response}catch{}return await c.match('./latest.html')||Response.error()} if(e.request.mode==='navigate' && (new URL(e.request.url).pathname===new URL('./',self.registration.scope).pathname||new URL(e.request.url).pathname===new URL('./index.html',self.registration.scope).pathname)){return await c.match('./index.html')||fetch(e.request)}return await c.match(e.request)||fetch(e.request)}));});
