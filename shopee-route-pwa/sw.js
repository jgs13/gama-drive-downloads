const CACHE="shopee-route-v175",RUNTIME="shopee-route-runtime-v1";
const CORE=["./","./index.html","./styles.css?v=175","./app.js?v=175","./sync.js","./circuit.js?v=175","./circuit.css?v=175","./spoke.js","./extras.js","./settings.js","./manifest.webmanifest","./icons/icon.svg"];
const LIBS=["https://cdn.jsdelivr.net/npm/exceljs@4.4.0/dist/exceljs.min.js","https://unpkg.com/leaflet@1.9.4/dist/leaflet.css","https://unpkg.com/leaflet@1.9.4/dist/leaflet.js","https://unpkg.com/leaflet-rotate@0.6.2/dist/leaflet-rotate.js"];
const CACHEABLE=["cdn.jsdelivr.net","unpkg.com","tile.openstreetmap.org","server.arcgisonline.com"];
self.addEventListener("install",e=>e.waitUntil((async()=>{
 const c=await caches.open(CACHE);await c.addAll(CORE);
 const r=await caches.open(RUNTIME);await Promise.all(LIBS.map(u=>r.add(u).catch(()=>{})));
 await self.skipWaiting();
})()));
self.addEventListener("activate",e=>e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x!==CACHE&&x!==RUNTIME).map(x=>caches.delete(x)))).then(()=>self.clients.claim())));
async function trim(cache,max){const keys=await cache.keys();for(let i=0;i<keys.length-max;i++)await cache.delete(keys[i]);}
self.addEventListener("fetch",e=>{
 const req=e.request,url=new URL(req.url);
 if(req.method!=="GET")return;
 if(url.origin===location.origin){
  e.respondWith(caches.match(req).then(c=>c||fetch(req).then(r=>{if(r.ok){const cp=r.clone();caches.open(CACHE).then(x=>x.put(req,cp));}return r;})));
  return;
 }
 if(CACHEABLE.some(h=>url.hostname===h||url.hostname.endsWith("."+h))){
  e.respondWith(caches.open(RUNTIME).then(async cache=>{
   const hit=await cache.match(req);
   const net=fetch(req).then(r=>{if(r.ok||r.type==="opaque"){cache.put(req,r.clone());trim(cache,800);}return r;}).catch(()=>hit);
   return hit||net;
  }));
 }
});
