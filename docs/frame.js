'use strict'
function framePanel({$,api,show,t}){
 let key='',current,worker,timer,previous,theme=0,layout
 const state=text=>$('frameNote').textContent=text
 const end=()=>{clearTimeout(timer);worker?.terminate();worker=null}
 const reset=()=>{end();current=null;previous=null;key='';layout=null;show('frameCard',false)}
 function draw(){
   if(!layout)return
   const [w,h]=layout,canvas=$('frameView')
   canvas.width=1920;canvas.height=h
   const c=canvas.getContext('2d'),gradient=c.createLinearGradient(0,0,1920,h)
   const colors=[['#adffe1','#7580ff'],['#ffdc8f','#ed6592'],['#bed1ff','#995de2']][theme]
   colors.forEach((color,i)=>gradient.addColorStop(i,color))
   c.fillStyle=gradient;c.fillRect(0,0,1920,h)
   c.fillStyle='#161e32';c.shadowColor='#12142b55';c.shadowBlur=42;c.shadowOffsetY=18
   c.beginPath();c.roundRect(96,96,w,h-192,36);c.fill()
   c.clip();c.shadowBlur=c.shadowOffsetY=0;c.shadowColor='transparent'
   c.strokeStyle=gradient;c.lineWidth=9
   for(let i=0;i<22;i++){c.beginPath();c.ellipse(1375+i*10,520+i*21,373-i*5,348-i*10,0,0,Math.PI*2);c.stroke()}
   c.fillStyle=colors[0];c.font='bold 36px Segoe UI';c.fillText('S H A R E S     /     S T U D I O',200,235)
   c.fillStyle='#fff';c.font='bold 120px Segoe UI'
   c.fillText($('frameText').value.trim()||'Good ideas',190,530,790);c.fillText('travel.',190,680)
   c.font='bold 34px Segoe UI';c.fillStyle=colors[0];c.fillText('FrameMint      /      '+1920+' × '+h,198,h-220)
 }
 $('frameText').oninput=draw
 $('frameColor').onclick=()=>{theme=(theme+1)%3;draw()}
 $('frameSave').onclick=()=>{if(layout)$('frameView').toBlob(blob=>{
   if(!blob)return
   const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download='FrameMint.png';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000)
 })}
 $('frameStop').onclick=async()=>{
   const row=current
   end()
   if(row)await api('frame',{op:'stop',id:row.id,stage:row.stage}).catch(()=>{})
 }
 function update(row){
   if(!row){reset();return}
   current=row;show('frameCard',true)
   if(row.boarding){
     show('frameControls',false)
     const running=['first','retry','repairing'].includes(row.stage)
     show('frameStop',running)
     state('Night Express   /   '+row.stage+'   ·   '+t('Sample dimensions only','예제 승차권 치수만 검사'))
     $('frameSize').textContent=row.results.map(r=>r.buffer+' / '+r.target+' px').join(' → ')
     const id=row.id+'-'+row.stage
     if(!['first','retry'].includes(row.stage)||id===key)return
     end();layout=null;key=id
     const control=boardingPass(document.createElement('canvas'),1024,'fixed')
     const sample=boardingPass($('frameView'),boardingWidth(),row.mode)
     void api('frame',{op:'boarding',id:row.id,stage:row.stage,sample,control}).catch(()=>{if(key===id)key=''})
     return
   }
   const status={building:'Building on host',first:'Render 01',repairing:'AI repair on host',retry:'Render 02',verified:'Verified'}
   state((status[row.stage]||row.stage)+'   ·   '+row.passed.map(x=>x+' / 16').join(' → '))
   show('frameStop',!!status[row.stage]&&row.stage!=='verified')
   show('frameControls',row.stage==='verified'&&!!layout)
   if(!row.artifact){end();return}
   const id=row.id+'-'+row.stage
   if(id===key)return
   end();key=id
   const w=worker=new Worker('/frame-worker.js')
   const done=async values=>{
     if(worker!==w||current!==row&&current?.stage!==row.stage)return
     end()
     if(values){
       if(row.stage==='first')previous=values[0]
       layout=values[0];draw()
       $('frameSize').textContent=(row.stage==='retry'&&previous?previous.join(' × ')+' → ':'')+layout.join(' × ')+t('   •   inner width / output height','   •   안쪽 너비 / 전체 높이')
     }
     try{await api('frame',{op:'observed',id:row.id,stage:row.stage,digest:row.artifact.digest,values})}
     catch{if(key===id)key=''}
   }
   w.onmessage=e=>void done(e.data);w.onerror=()=>void done(null)
   timer=setTimeout(()=>void done(null),12000)
   w.postMessage({artifact:row.artifact,stage:row.stage})
 }
 return {update,reset}
}
