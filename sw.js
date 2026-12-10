const CACHE='zelowy-public-v1';
const BASE=new URL('./',self.location.href);
const FILES=['offline.js','offline.html','style.css','app.js','pwa.js','finance.js','payments.js','goals.js','cloud.js','config.js','login-limit.js','installments.js','backup.js','recurring.js','manifest.webmanifest','assets/zm-mark.png','assets/pwa-192.png','assets/pwa-512.png','assets/pwa-maskable-512.png'];
const PUBLIC_URLS=new Set(FILES.map(path=>new URL(path,BASE).href));
self.addEventListener('install',event=>{
  event.waitUntil(caches.open(CACHE).then(cache=>cache.addAll([...PUBLIC_URLS])));
});
self.addEventListener('activate',event=>{
  event.waitUntil((async()=>{
    for(const name of await caches.keys())if(name.startsWith('zelowy-public-')&&name!==CACHE)await caches.delete(name);
    await self.clients.claim();
  })());
});
self.addEventListener('message',event=>{if(event.data?.type==='ACTIVATE_UPDATE')self.skipWaiting();});
self.addEventListener('fetch',event=>{
  const request=event.request,url=new URL(request.url);
  // Nunca intercepta Auth, APIs Supabase, POSTs, backups ou arquivos fora da lista pública.
  if(request.method!=='GET'||url.origin!==BASE.origin)return;
  if(request.mode==='navigate'&&(url.pathname===BASE.pathname||url.pathname===new URL('index.html',BASE).pathname)){
    event.respondWith(fetch(request).catch(()=>caches.open(CACHE).then(cache=>cache.match(new URL('offline.html',BASE).href))));
    return;
  }
  if(!PUBLIC_URLS.has(url.href))return;
  event.respondWith((async()=>{
    try{
      const response=await fetch(request);
      if(response.ok&&response.type!=='opaque'){
        const cache=await caches.open(CACHE);await cache.put(request,response.clone());
      }
      return response;
    }catch{
      const cached=await caches.match(request);
      if(cached)return cached;
      return Response.error();
    }
  })());
});
