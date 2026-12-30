const key='ciao-gelato-250-v1'
const files=['./','./index.html','./price.js','./shop.js','./shop.css','./flavors.png','./scoop.svg','./manifest.webmanifest']
self.addEventListener('install',e=>e.waitUntil(caches.open(key).then(c=>c.addAll(files))))
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('ciao-gelato-')&&k!==key).map(k=>caches.delete(k)))) ))
self.addEventListener('fetch',e=>{
 if(e.request.method==='GET'&&files.some(f=>new URL(f,self.registration.scope).href===e.request.url))
   e.respondWith(caches.open(key).then(c=>c.match(e.request)).then(hit=>hit||fetch(e.request)))
})
