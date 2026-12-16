const CACHE='maas-field-shell-v1';
self.addEventListener('install',event=>event.waitUntil((async()=>{
  const cache=await caches.open(CACHE);
  const page=await fetch('/',{cache:'reload'});
  if(!page.ok)throw new Error('Shell unavailable');
  const html=await page.clone().text();
  await cache.put('/',page);
  const assets=[...html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map(m=>m[1]);
  await cache.addAll(assets);
  await self.skipWaiting();
})()));
self.addEventListener('activate',event=>event.waitUntil((async()=>{
  for(const key of await caches.keys())if(key.startsWith('maas-field-shell-')&&key!==CACHE)await caches.delete(key);
  await self.clients.claim();
})()));
self.addEventListener('fetch',event=>{
  const u=new URL(event.request.url);
  if(event.request.method!=='GET'||u.origin!==self.location.origin||u.pathname.startsWith('/api/'))return;
  if(event.request.mode==='navigate')event.respondWith(fetch(event.request).catch(()=>caches.match('/')));
  else if(u.pathname.startsWith('/assets/'))event.respondWith((async()=>{
    const cache=await caches.open(CACHE),hit=await cache.match(event.request);
    if(hit)return hit;
    const r=await fetch(event.request);if(r.ok)await cache.put(event.request,r.clone());return r;
  })());
});
