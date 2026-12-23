'use strict'
// Paint numbers and colors only. No model-generated XML enters the DOM.
function paintArt(canvas,shapes){
 canvas.width=canvas.height=512
 const ctx=canvas.getContext('2d')
 ctx.fillStyle='#fff';ctx.fillRect(0,0,512,512)
 for(const {type,a} of shapes){
   const path=new Path2D()
   if(type==='rect')path.rect(a.x||0,a.y||0,a.width||512,a.height||512)
   if(type==='circle'||type==='ellipse')path.ellipse(a.cx||0,a.cy||0,Math.abs(a.r||a.rx||0),Math.abs(a.r||a.ry||0),0,0,2*Math.PI)
   if(type==='path')path.addPath(new Path2D(a.d))
   if(type==='polygon')path.addPath(new Path2D('M'+a.points+'Z'))
   if(type==='line'){path.moveTo(a.x1,a.y1);path.lineTo(a.x2,a.y2)}
   if(a.fill!=='none'&&type!=='line'){ctx.fillStyle='#111';ctx.fillStyle=a.fill||'#111';ctx.fill(path)}
   if(a.stroke&&a.stroke!=='none'){ctx.strokeStyle=a.stroke;ctx.lineWidth=Math.min(64,a['stroke-width']||1);ctx.stroke(path)}
 }
}

function paintLandscape(canvas,{colors,x,y}){
 canvas.width=canvas.height=512
 const c=canvas.getContext('2d')
 const [sky,rim,sun,far,near,water]=colors
 let seed=parseInt(sky.slice(1),16)
 const rand=()=>((seed=seed*16807%2147483647)/2147483647)
 function gradient(top,bottom,a,b){
   const g=c.createLinearGradient(0,top,0,bottom)
   g.addColorStop(0,a);g.addColorStop(1,b)
   return g
 }
 c.fillStyle=gradient(0,310,sky,rim);c.fillRect(0,0,512,312)
 c.fillStyle=sun
 for(let i=0;i<56;i++){
   c.globalAlpha=rand()*.6
   c.fillRect(rand()*512,rand()*145,1.4,1.4)
 }
 c.globalAlpha=1
 c.beginPath();c.arc(x,y,73,0,2*Math.PI);c.fill()
 function ridge(path,paint){c.fillStyle=paint;c.fill(new Path2D(path))}
 ridge('M0 152L24 175 45 167 137 236 181 218 280 273 414 180 428 192 512 125V316H0Z',gradient(164,307,far,rim))
 ridge('M0 190L45 220 63 214 131 257 211 280 255 308 392 216 436 245 512 202V316H0Z',far)
 ridge('M0 250L81 272 105 286 243 306 378 279 505 218 512 217V312H0Z',near)
 c.fillStyle=gradient(310,493,rim,water);c.fillRect(0,310,512,202)
 for(let i=0;i<520;i++){
   const d=rand(),u=x+(rand()-.5)*(90+220*d)
   c.globalAlpha=rand()*(1-d)*.85
   c.fillStyle=rand()>.25?sun:rim
   c.fillRect(u,312+d*195,rand()*30,1+d*2)
 }
 c.globalAlpha=1
 ridge('M0 310Q105 329 210 326L112 340 0 352Z M512 310L291 346 437 352 512 396Z',near)
 ridge('M0 369L61 390 115 430 208 448 327 512H0Z M512 376L418 419 337 456 296 463 236 512H512Z',water)
 for(let i=0;i<45;i++){
   const side=rand()<.5,u=rand()*131,b=395+u*.43,h=rand()*(150-u*.7),pos=side?u:512-u
   c.fillStyle=water;c.fillRect(pos-1,b-h,2,h+6)
   for(let k=1;k<7;k++){
     const w=k*h*.025,z=b-h+k*h*.14
     ridge('M'+pos+' '+(z-h*.16)+' L'+(pos+w)+' '+z+' H'+(pos-w)+'Z',water)
   }
 }
 for(let i=0;i<24000;i++){
   c.fillStyle=i%2?'#ffffff12':'#0000000e'
   c.fillRect(rand()*512,rand()*512,1,1)
 }
}
