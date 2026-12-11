const V="school-v3";
const SHELL=["./","./index.html","./manifest.webmanifest","./config.js","./icon-192.png","./icon-512.png"];
const LIBS=["https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js",
 "https://cdnjs.cloudflare.com/ajax/libs/qrcode-generator/1.4.4/qrcode.min.js",
 "https://cdnjs.cloudflare.com/ajax/libs/jsQR/1.4.0/jsQR.min.js"];
self.addEventListener("install",e=>{e.waitUntil((async()=>{const c=await caches.open(V);
 await Promise.all(SHELL.map(async u=>{try{await c.put(u,await fetch(u,{cache:"reload"}))}catch(_){}}));
 await Promise.all(LIBS.map(async u=>{try{await c.put(u,await fetch(u,{mode:"no-cors"}))}catch(_){}}));
 self.skipWaiting()})())});
self.addEventListener("activate",e=>{e.waitUntil((async()=>{for(const k of await caches.keys())if(k!==V)await caches.delete(k);await clients.claim()})())});
// ملفات التطبيق: الشبكة أولاً (تحديث فوري)، والنسخة المحفوظة عند انقطاع الإنترنت. المكتبات الخارجية: من الذاكرة أولاً.
self.addEventListener("fetch",e=>{const r=e.request,u=new URL(r.url);if(r.method!=="GET")return;
 if(u.hostname.endsWith(".supabase.co"))return;
 e.respondWith((async()=>{const c=await caches.open(V);
  if(u.origin===location.origin){
   try{const res=await fetch(r,{cache:"no-store"});if(res&&res.ok)c.put(r,res.clone());return res}
   catch(_){return(await c.match(r,{ignoreSearch:true}))||(r.mode==="navigate"?await c.match("./index.html"):null)||Response.error()}}
  const hit=await c.match(r);if(hit)return hit;
  try{const res=await fetch(r);if(res&&(res.ok||res.type==="opaque"))c.put(r,res.clone());return res}catch(_){return Response.error()}})())});
