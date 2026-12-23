// Typography and layout stay on the field device. No upload or remote fonts.
function saveAdPoster(product,copy) {
  const canvas=document.createElement('canvas')
  canvas.width=canvas.height=1080
  const ctx=canvas.getContext('2d')
  const gradient=ctx.createLinearGradient(10,10,1070,1070)
  gradient.addColorStop(0,'#113b37')
  gradient.addColorStop(1,'#006858')
  ctx.fillStyle=gradient
  ctx.fillRect(0,0,1080,1080)
  ctx.fillStyle='#ffba6a'
  ctx.beginPath();ctx.arc(920,70,265,0,2*Math.PI);ctx.fill()
  ctx.fillStyle='#ec9152'
  ctx.beginPath();ctx.arc(1050,112,180,0,2*Math.PI);ctx.fill()
  ctx.strokeStyle='#ffefce'
  ctx.lineWidth=2
  ctx.strokeRect(42,42,996,996)
  ctx.fillStyle='#fff2d6'
  ctx.font='bold 33px "Segoe UI",sans-serif'
  ctx.fillText(product,86,148,540)
  function lines(size) {
    ctx.font='bold '+size+'px "Segoe UI",sans-serif'
    const out=[]
    for(const paragraph of copy.split('\n')){
      let line=''
      for(const word of paragraph.trim().split(/\s+/)){
        if(line&&ctx.measureText(line+' '+word).width>905){out.push(line);line=''}
        if(line)line+=' '
        for(const c of word){
          if(ctx.measureText(line+c).width>905){out.push(line);line=''}
          line+=c
        }
      }
      if(line)out.push(line)
    }
    return out
  }
  for(let size=92;size>=18;size-=2){
    const rows=lines(size)
    if(rows.length*size*1.32>630)continue
    const top=682-(rows.length-1)*size*.66
    rows.forEach((row,i)=>ctx.fillText(row,86,top+i*size*1.32,910))
    showPicture(canvas,product,'ShareS-ad.png')
    return true
  }
  return false
}

function showPicture(canvas,product,name){
    const ko=document.documentElement.lang==='ko'
    const dialog=document.createElement('dialog')
    dialog.className='posterDialog'
    const link=document.createElement('a')
    const close=document.createElement('button')
    const note=document.createElement('p')
    const image=document.createElement('img')
    link.download=name
    link.textContent=ko?'PNG 다운로드':'Download PNG'
    close.textContent=ko?'닫기':'Close'
    note.textContent=ko?canvas.width+' × '+canvas.height+' · 다운로드가 안 되면 이미지를 길게 누르거나 우클릭해 저장하세요.':canvas.width+' × '+canvas.height+' · Long-press or right-click the image to save if downloads are unavailable.'
    close.onclick=()=>dialog.close()
    dialog.onclose=()=>{if(image.src)URL.revokeObjectURL(image.src);dialog.remove()}
    image.alt=product
    dialog.append(link,close,note,image)
    document.body.append(dialog)
    dialog.showModal()
    canvas.toBlob(blob=>{
      if(blob&&dialog.open)link.href=image.src=URL.createObjectURL(blob)
    },'image/png')
}
