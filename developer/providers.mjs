const ensure=value=>{if(!value)throw Error('Check AI configuration or input')}
const model=x=>typeof x==='string'&&/^[a-zA-Z0-9_./:-]{1,80}$/.test(x)
const modes=['chat','summary','draft','rewrite','translate']
const clean=(s,max)=>typeof s==='string'&&s.trim()&&s.length<=max&&!/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(s)

// Never send raw model markup to a browser. Extract only bounded drawing data.
export function drawing(text){
  const shapes=[]
  for(const match of text.matchAll(/<(rect|circle|ellipse|path|polygon|line)\b([^>]{1,1600})>/gi)){
    const type=match[1].toLowerCase(),a={}
    for(const [,k,v] of match[2].matchAll(/([a-z0-9-]+)\s*=\s*["']([^"']+)["']/gi)){
      if(['fill','stroke'].includes(k)&&/^(?:#[0-9a-f]{3}|#[0-9a-f]{6}|[a-z]{3,18})$/i.test(v))a[k]=v
      if(['x','y','r','rx','ry','width','height','cx','cy','x1','x2','y1','y2','stroke-width'].includes(k)&&
        Number.isFinite(+v)&&Math.abs(+v)<=2048)a[k]=Number(v)
      if(k==='d'&&/^[Mm][MmLlHhVvCcSsQqTtAaZz ,0-9.\-]+$/.test(v))a.d=v
      if(k==='points'&&/^[ ,0-9.\-]+$/.test(v))a.points=v
    }
    if(type==='path'&&!a.d||type==='polygon'&&!a.points)continue
    shapes.push({type,a})
    if(shapes.length===60)break
  }
  ensure(shapes.length>=2)
  return shapes
}

async function json(res,limit){
  if(!res.ok||!res.body){await res.body?.cancel();throw Error('Provider unavailable')}
  let bytes=Buffer.alloc(0)
  for await(const part of res.body){
    ensure(part.length+bytes.length<=limit)
    bytes=Buffer.concat([bytes,part])
  }
  return JSON.parse(bytes.toString())
}

export function providers(env={},request=fetch){
  const list=[]
  const ports={}
  function local(id,name,port){
    if(!name)return
    ensure(model(name)&&Number.isInteger(port)&&port>=1024&&port<=65535)
    list.push({id,model:name})
    ports[id]=port
  }
  local('llama',env.SHARES_AI_MODEL,Number(env.SHARES_AI_PORT??8080))
  local('ollama',env.SHARES_OLLAMA_MODEL,Number(env.SHARES_OLLAMA_PORT??11434))
  if(env.SHARES_OPENAI_MODEL){
    ensure(model(env.SHARES_OPENAI_MODEL)&&env.SHARES_OPENAI_KEY?.trim())
    list.push({id:'openai',model:env.SHARES_OPENAI_MODEL,cloud:true})
  }
  for(const p of [...list]){
    if(!p.cloud)list.push({id:p.id+'-land',model:p.model+' · Landscape',image:true},{id:p.id+'-art',model:p.model+' · Vector',image:true})
  }
  if(env.SHARES_IMAGE_MODEL){
    local('diffusion',env.SHARES_IMAGE_MODEL,Number(env.SHARES_IMAGE_PORT??7860))
    list.at(-1).image=true
  }
  function prepare({provider,mode,input,history=[],lang,consent},cloud){
    const p=list.find(v=>v.id===provider)
    ensure(p&&clean(input,4000)&&['ko','en'].includes(lang))
    const art=p.image&&p.id!=='diffusion'
    if(p.image)ensure(mode==='image'&&input.length<=380)
    if(p.id==='diffusion'){
      ensure(!/[<>\r\n]/.test(input))
      return async signal=>{
        const res=await request('http://127.0.0.1:'+ports.diffusion+'/v1/images/generations',{
          method:'POST',redirect:'error',headers:{'Content-Type':'application/json'},
          signal:AbortSignal.any([signal,AbortSignal.timeout(240000)]),
          body:JSON.stringify({model:p.model,prompt:input,size:'512x512',n:1,response_format:'b64_json'})})
        const png=(await json(res,2200000)).data?.[0]?.b64_json
        ensure(typeof png==='string'&&png.startsWith('iVBORw0KGgo')&&/^[A-Za-z0-9+/]+=*$/.test(png))
        const b=Buffer.from(png,'base64')
        ensure(b.length>40&&b.toString('ascii',12,16)==='IHDR'&&b.readUInt32BE(16)===512&&b.readUInt32BE(20)===512)
        // Strip text and other non-rendering chunks, including prompt metadata.
        const chunks=[b.subarray(0,8)]
        let hasPixels=false
        for(let i=8;i+12<=b.length;){
          const end=i+12+b.readUInt32BE(i),name=b.toString('ascii',i+4,i+8)
          ensure(end<=b.length)
          if(['IHDR','IDAT','PLTE','tRNS','IEND'].includes(name))chunks.push(b.subarray(i,end))
          if(name==='IDAT')hasPixels=true
          if(name==='IEND'&&hasPixels)return {png:Buffer.concat(chunks).toString('base64')}
          i=end
        }
        throw Error('Invalid PNG')
      }
    }
    const land=p.id.endsWith('-land')
    const source=art?list.find(v=>v.id+(land?'-land':'-art')===p.id):p
    ensure(art||modes.includes(mode)&&(!p.cloud||cloud&&consent===true))
    ensure(Array.isArray(history)&&history.length<5&&history.length%2===0&&(mode==='chat'||!history.length))
    const prompts={chat:'Answer the latest question. Keep your answer concise.',summary:'Summarize the supplied text as concise bullet points. Preserve dates and numbers.',
      draft:'Draft a short professional document from these notes. Do not invent facts.',
      rewrite:'Rewrite this text for clarity. Preserve facts, dates and numbers.',
      translate:'Translate the text faithfully. Return only the translation.'}
    const messages=[{role:'system',content:land?'Choose six contrasting hex colors for a mountain lake landscape poster matching the given scene. Order sky, horizon, sun or moon, far ridge, near ridge, lake. Then give the sun center X and Y between 110 and 310. Reply as one line, for example #554591 #ffa561 #fff095 #915673 #472357 #17164b 300 155.':art?'You are a minimalist poster designer. Return SVG only. Canvas 512x512. Draw 6 to 10 large simple shapes, back to front. Allowed elements are rect, circle, ellipse and polygon. NO path or text. Use this syntax and adapt the colors and layout to the request: <svg><rect width="512" height="512" fill="#ffaf75"/><circle cx="250" cy="190" r="105" fill="#ffe296"/><polygon points="0,345 154,159 310,345" fill="#d25154"/><polygon points="169,345 349,204 512,330 512,349" fill="#69275c"/><rect y="345" width="512" height="167" fill="#103155"/><ellipse cx="250" cy="380" rx="78" ry="5" fill="#ffaf75"/></svg>':prompts[mode]+' Write in '+(lang==='ko'?'Korean':'English')+'.'}]
    for(const [i,item] of history.entries()){
      ensure(clean(item,1200))
      messages.push({role:i%2?'assistant':'user',content:item})
    }
    messages.push({role:'user',content:input})
    return async signal=>{
      const ollama=source.id==='ollama'
      const url=p.cloud?'https://api.openai.com/v1/chat/completions':
        'http://127.0.0.1:'+ports[source.id]+(ollama?'/api/chat':'/v1/chat/completions')
      const res=await request(url,{method:'POST',redirect:'error',
        signal:AbortSignal.any([signal,AbortSignal.timeout(90000)]),
        headers:{'Content-Type':'application/json',...(p.cloud?{Authorization:'Bearer '+env.SHARES_OPENAI_KEY}:{})},
        body:JSON.stringify({model:source.model,stream:false,messages,...(ollama?{options:{num_predict:art?560:480}}:
          p.cloud?{max_completion_tokens:800,store:false}:{max_tokens:art?560:480,temperature:0.4})})})
      const reply=await json(res,65536)
      const text=(ollama?reply.message:reply.choices?.[0]?.message)?.content
      ensure(clean(text,12000))
      if(land){
        const picked=text.match(/#[0-9a-f]{6}\b/gi)??[]
        ensure(picked.length>=2)
        const colors=['#745290','#ffab79','#ffed99','#ab576d','#623758','#233758'].map((c,i)=>picked[i]??c)
        const coords=text.replace(/#[0-9a-f]{6}/gi,'').match(/\b[123]\d\d\b/g)?.map(Number)
        return {landscape:{colors,x:Math.min(310,coords?.[0]||300),y:Math.min(240,coords?.[1]||155)}}
      }
      return art?{shapes:drawing(text)}:{text:text.trim()}
    }
  }
  return {list,prepare}
}
