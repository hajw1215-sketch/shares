'use strict'
function drawHostPoster(canvas,art){
 const w=1080,h=1350
 canvas.width=w;canvas.height=h
 const c=canvas.getContext('2d')
 const [ink,paper,sun,accent]=({midnight:['#15233d','#fff1d1','#ffbd79','#48759b'],
   forest:['#093f38','#fff3c8','#f7bc60','#458277'],
   terracotta:['#722d29','#fff2de','#ffb673','#bf6652']})[art.theme]||['#303847','#fff4da','#efc27b','#526987']
 const circle=(x,y,r,col)=>{c.fillStyle=col;c.beginPath();c.arc(x,y,r,0,Math.PI*2);c.fill()}
 const label=(text,x,y,size,color,weight='700',font='Malgun Gothic, sans-serif',max=936)=>{
   c.fillStyle=color;c.font=weight+' '+size+'px '+font;c.fillText(text,x,y,max)
 }
 c.fillStyle=ink;c.fillRect(0,0,w,h)
 c.strokeStyle=paper;c.lineWidth=2;c.strokeRect(38,38,w-76,h-76)
 c.fillStyle=paper;c.fillRect(80,155,920,2)
 label(art.brand,80,119,46,paper)
 c.textAlign='right';label('M O O N L I G H T    /    C A F É',1000,112,24,paper)
 c.textAlign='center'
 if(art.line)label(art.line,540,353,44,sun,'italic','Georgia,serif',860)
 if(art.title)label(art.title,540,279,82,paper)
 if(art.step>=3){
   const moon=art.left?365:715
   circle(moon,632,209,sun)
   if(art.stars){
     for(let i=0;i<44;i++){
       const x=99+(i*101)%867,y=409+(i*i*41)%501
       if(Math.hypot(x-moon,y-632)>230)circle(x,y,1+i%4,paper)
     }
   }else{
     c.strokeStyle=paper;c.lineWidth=2
     for(const r of [240,270,300]){c.beginPath();c.arc(moon,632,r,-.7,2.98);c.stroke()}
   }
   c.fillStyle=accent;c.beginPath();c.ellipse(540,956,332,43,0,0,7);c.fill()
   c.save();c.translate(540,705);c.rotate(-.075)
   c.lineWidth=14;c.strokeStyle=paper;c.beginPath();c.moveTo(56,-95);c.lineTo(141,-261);c.stroke()
   const g=c.createLinearGradient(0,-151,0,224)
   g.addColorStop(0,'#5b2c1f');g.addColorStop(.37,'#a7582b');g.addColorStop(.7,'#d7985a');g.addColorStop(1,'#fbe1b4')
   c.fillStyle=g;c.lineWidth=8;c.beginPath();c.moveTo(-157,-145);c.lineTo(157,-145);c.lineTo(120,216);c.quadraticCurveTo(0,250,-120,216);c.closePath();c.fill();c.stroke()
   c.beginPath();c.ellipse(0,-145,157,26,0,0,7);c.fillStyle='#733a27';c.fill();c.stroke()
   for(let i=0;i<4;i++){
     c.save();c.translate(-111+i*71,-142+i%2*20);c.rotate(i*.54-.42)
     c.fillStyle='#fff8e7bb';c.beginPath();c.roundRect(-30,-28,61,56,12);c.fill();c.restore()
   }
   circle(0,44,77,ink);circle(0,44,51,paper);circle(19,24,43,ink)
   c.restore()
 }
 c.fillStyle=paper;c.fillRect(80,1040,920,2)
 label(art.product,540,1136,52,paper)
 label(art.offer,540,1231,65,sun)
 return canvas
}
