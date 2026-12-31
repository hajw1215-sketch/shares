'use strict'
// A fixed sample only. Nothing is read outside its own canvas.
function boardingWidth(view=window){
  return Math.max(320,Math.min(3840,Math.round(view.innerWidth*view.devicePixelRatio)))
}
function boardingPass(canvas,target,mode){
  if(!Number.isInteger(target)||target<320||target>3840||!['fixed','fit'].includes(mode))throw Error('Invalid sample')
  const buffer=mode==='fit'?target:1024
  canvas.width=buffer
  canvas.height=Math.round(target*0.36)
  const c=canvas.getContext('2d',{willReadFrequently:true})
  c.fillStyle='#132742';c.fillRect(0,0,buffer,canvas.height)
  c.save()
  c.scale(target/1000,target/1000)
  c.fillStyle='#1d385c';c.beginPath();c.arc(395,180,225,0,Math.PI*2);c.fill()
  c.fillStyle='#132742';c.beginPath();c.arc(395,180,188,0,Math.PI*2);c.fill()
  c.fillStyle='#a5f5cb';c.fillRect(776,0,224,360)
  const line=(text,x,y,size,col='#fffaf0',weight=700)=>{
    c.font=weight+' '+size+'px "Segoe UI",Arial,sans-serif'
    c.fillStyle=col;c.fillText(text,x,y)
  }
  line('S H A R E S    /    N I G H T   E X P R E S S',43,57,21,'#a5f5cb')
  line('SEL',40,211,123,'#fffaf0',900);line('PUS',465,211,123,'#fffaf0',900)
  c.strokeStyle='#a5f5cb';c.lineWidth=8;c.beginPath();c.moveTo(310,170);c.lineTo(426,170)
  c.moveTo(391,135);c.lineTo(426,170);c.lineTo(391,205);c.stroke()
  line('SEOUL    21:05',47,300,26);line('BUSAN    23:49',468,300,26)
  line('G A T E',814,67,29,'#132742');line('08',810,214,130,'#132742',900)
  for(let i=0;i<38;i++)c.fillRect(808+i*4.2,258,1+(i*7%3),40)
  c.restore()
  // Measure the solid edge of the gate stub, not a font or a DOM estimate.
  const [r,g,b,a]=c.getImageData(target-1,4,1,1).data
  return {target,buffer,edge:r===165&&g===245&&b===203&&a===255}
}
