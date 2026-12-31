'use strict'
let sunsetCache
function festivalPoster(canvas,{title='AFTERGLOW',cell=106,height=1350,theme=0,photo=null,date='AUG 21 — 23   /   2027',place='SEOUL   •   KOREA'}={}){
 const w=1080,h=height
 canvas.width=w;canvas.height=h
 const c=canvas.getContext('2d')
 let seed=8272
 const rand=()=>((seed=seed*16807%2147483647)/2147483647)
 const [sky,mid,edge,sun,ink,cream,light]=[
  ['#130934','#81269c','#ff644a','#ffdf6b','#100c29','#fff7d5','#ff623d'],
  ['#001b39','#006785','#36ded1','#e6fe89','#00192b','#f3ffcf','#affa77'],
  ['#230729','#a91659','#fe6a3d','#fff09e','#210829','#fff0d6','#ff8da6']
 ][theme]
 function fill(color,x,y,a,b){c.fillStyle=color;c.fillRect(x,y,a,b)}
 function disc(x,y,r,col){c.beginPath();c.arc(x,y,r,0,2*Math.PI);c.fillStyle=col;c.fill()}
 function grad(y,z,colors){const g=c.createLinearGradient(0,y,0,z);colors.forEach((v,i)=>g.addColorStop(i/(colors.length-1),v));return g}
 function label(txt,x,y,size,col=cream,align='left',weight=700,max=w){
  c.font=weight+' '+size+'px Arial, sans-serif';c.fillStyle=col;c.textAlign=align;c.fillText(txt,x,y,max)
 }
 const horizon=h*.685,cy=h*.536
 fill(grad(0,horizon,[sky,sky,mid,edge]),0,0,w,h)
 if(photo){
  const scale=Math.max(w/photo.width,h/photo.height),a=photo.width*scale,b=photo.height*scale
  c.drawImage(photo,(w-a)/2,(h-b)/2,a,b)
  fill(grad(0,h,['#0f0b2bbd','#150e210a','#0b0526ea']),0,0,w,h)
 }else if(sunsetCache?.key===theme+":"+h){
  c.drawImage(sunsetCache.image,0,0)
 }else{
  for(let i=0;i<600;i++)disc(rand()*w,rand()*horizon,rand()*1.5,cream+'99')
  const radius=Math.min(h*.23,354)
  const g=c.createRadialGradient(540,cy,80,540,cy,radius*1.85)
  g.addColorStop(0,edge);g.addColorStop(1,edge+'00');fill(g,0,0,w,horizon)
  disc(540,cy,radius,grad(cy-radius,cy+radius,[sun,light,edge]))
  for(let i=0;i<12;i++)fill(mid+'80',0,cy+12+i*18,w,2+i*.8)
  for(let j=0;j<4;j++){
   c.beginPath();c.moveTo(0,horizon)
   for(let x=0;x<=w+4;x+=4){
    const z=Math.abs(x-570)/540
    const y=horizon-18-z*(225-j*42)+Math.sin(x/72+j*3)*32+Math.sin(x/19+j*5)*7+rand()*7+j*10
    c.lineTo(x,y)
   }
   c.lineTo(w,horizon);c.fillStyle=[mid,sky+'ad',ink+'d9',ink][j];c.fill()
  }
  fill(grad(horizon,h,[mid,sky,ink,ink]),0,horizon,w,h-horizon)
  for(let i=0;i<2900;i++){
    const y=rand()**1.5*h*.22,x=rand()*w
    const refl=Math.abs(x-540)<rand()*(148+y*.45)
    fill((refl?(rand()<.6?light:sun):mid)+(y<95?'a0':'48'),x,horizon+y,rand()*69+7,rand()*3+1)
  }
  for(let i=0;i<7;i++){
    const x=90+rand()*900,y=h*.29+rand()*h*.2
    c.save();c.translate(x,y);c.rotate(.16)
    for(let n=0;n<4;n++){c.beginPath();c.moveTo(-2,0);c.lineTo(0,-14);c.lineTo(2,0);c.fillStyle=cream;c.fill();c.rotate(Math.PI/2)}c.restore()
  }
  fill(grad(h*.74,h,['#00000000',ink]),0,h*.74,w,h*.26)
  const img=c.getImageData(0,0,w,h),d=img.data
  for(let i=0;i<d.length;i+=4){const v=(rand()-.5)*18;d[i]+=v;d[i+1]+=v;d[i+2]+=v}
  c.putImageData(img,0,0)
  const copy=document.createElement("canvas")
  copy.width=w;copy.height=h;copy.getContext("2d").drawImage(canvas,0,0)
  sunsetCache={key:theme+":"+h,image:copy}
 }
 label('S O L A R    /    S O U N D',60,73,25)
 label('OPEN AIR     +     03 DAYS',1020,73,25,cream,'right')
 fill(cream,60,101,960,2)
 const tw = cell * Array.from(title).length
 c.save();c.font='900 238px Arial, sans-serif';c.textAlign='center'
 c.translate(540,Math.min(310,h*.255));c.scale(tw/c.measureText(title).width,Math.min(1,h/1350))
 c.fillStyle=cream;c.fillText(title,0,0);c.restore()
 label('M U S I C      +      A R T S      F E S T I V A L',540,Math.min(378,h*.31),28,cream,'center')
 label(date,60,h-154,66,cream,'left',900,950)
 fill(cream,60,h-113,960,2)
 label(place,60,h-53,31,cream,'left',700,650)
 label('SUNSET  →  LATE',1020,h-53,27,sun,'right')
 return {titleWidth:tw,safeWidth:960}
}
