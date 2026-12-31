'use strict'
const get=id=>document.getElementById(id)
let photo,theme=0,height=1350,broken=false
const canvas=get('poster')
if(new URLSearchParams(location.search).get('case')==='emoji')get('title').value='MOON🌙LIGHT'
function render(){
 const title=Array.from(get('title').value.trim().toUpperCase()||'AFTERGLOW').slice(0,18).join('')
 const cell=broken?176:PosterFit.fit(176,Math.floor(960/Array.from(title).length))
 const {titleWidth}=festivalPoster(canvas,{title,cell,height,photo,theme,
   date:get('date').value.toUpperCase(),place:get('place').value.toUpperCase()})
 get('meter').textContent=titleWidth+' / 960 px'
 get('size').textContent='1080 × '+height
 get('state').textContent=titleWidth>960?'Title too wide':broken?'Original size':'Auto-fit on'
 get('state').style.color=titleWidth>960?'#ff936b':''
}
for(const field of ['title','date','place'])get(field).oninput=render
for(const param of ['theme','height']){
 const buttons=document.querySelectorAll('[data-'+param+']')
 for(const btn of buttons)btn.onclick=()=>{
  for(const b of buttons)b.setAttribute('aria-pressed',String(btn===b))
  if(param==='theme')theme=Number(btn.dataset.theme)
  else height=Number(btn.dataset.height)
  render()
 }
}
get('upload').onclick=()=>get('photo').click()
get('photo').onchange=async e=>{
 const [file]=e.target.files
 if(!file)return
 e.target.value=''
 try{
  if(file.size>15*1024*1024||!['image/jpeg','image/png','image/webp'].includes(file.type))throw Error()
  const bitmap=await createImageBitmap(file)
  if(bitmap.width*bitmap.height>32000000){bitmap.close();throw Error()}
  photo?.close();photo=bitmap;get('remove').hidden=false
  get('note').textContent='Using your photo locally. Restore sunset for palette artwork.'
  render()
 }catch{get('note').textContent='Choose a PNG, JPEG or WebP up to 15 MB and 32 MP.'}
}
get('remove').onclick=()=>{photo?.close();photo=null;get('remove').hidden=true;get('note').textContent='Photos stay in this tab. No account needed.';render()}
get('compare').onclick=()=>{
 broken=!broken;get('compare').setAttribute('aria-pressed',String(broken))
 get('compare').textContent=broken?'Apply the AI fix':'Show original bug';render()
 if(matchMedia('(max-width:800px)').matches)canvas.scrollIntoView({block:'center'})
}
get('export').onclick=()=>canvas.toBlob(blob=>{
 if(!blob)return
 const a=document.createElement('a')
 a.href=URL.createObjectURL(blob);a.download='afterglow-'+height+'.png';a.click()
 setTimeout(()=>URL.revokeObjectURL(a.href),5000)
})
render()
