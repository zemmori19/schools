const V="school-v2";
const SHELL=["./","./index.html","./manifest.webmanifest","./config.js","./icon-192.png","./icon-512.png"];
const LIBS=["https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js",
 "https://cdnjs.cloudflare.com/ajax/libs/qrcode-generator/1.4.4/qrcode.min.js",
 "https://cdnjs.cloudflare.com/ajax/libs/jsQR/1.4.0/jsQR.min.js"];
self.addEventListener("install",e=>{e.waitUntil((async()=>{const c=await caches.open(V);
 await Promise.all(SHELL.map(u=>c.add(u).catch(()=>{})));
 await Promise.all(LIBS.map(async u=>{try{c.put(u,await fetch(u,{mode:"no-cors"}))}catch(_){}}));
 self.skipWaiting()})())});
self.addEventListener("activate",e=>{e.waitUntil((async()=>{for(const k of await caches.keys())if(k!==V)await caches.delete(k);await clients.claim()})())});
self.addEventListener("fetch",e=>{const r=e.request,u=new URL(r.url);if(r.method!=="GET")return;
 if(u.hostname.endsWith(".supabase.co")||u.pathname.startsWith("/rest/")||u.pathname.startsWith("/auth/"))return;
 e.respondWith((async()=>{const c=await caches.open(V);const hit=await c.match(r,{ignoreSearch:true});
  const net=fetch(r).then(res=>{if(res&&(res.ok||res.type==="opaque"))c.put(r,res.clone());return res}).catch(()=>null);
  if(hit){if(u.origin===location.origin)e.waitUntil(net);return hit}
  const res=await net;if(res)return res;
  if(r.mode==="navigate")return(await c.match("./index.html"))||Response.error();return Response.error()})())});
