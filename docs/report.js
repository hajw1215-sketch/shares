'use strict'
// The agent takes only a named report type. Files always come from local user interaction.
function reportAgent({$,api,t,show}){
  const sample=['date,item,quantity,unit_price','2026-12-01,Latte,3,4500','2026-12-01,Tea,2,3500','2026-12-02,Latte,4,4500','2026-12-02,Tea,1,3500'].join('\n')
  const file=$('reportCSV'),save=$('reportSave'),decline=$('reportNo')
  const message=s=>{$('reportState').textContent=s}
  let current,text='',busy=false,completed,epoch=0
  function render(csv,mode){
    const lines=csv.replace(/^\uFEFF/,'').trim().split(/\r?\n/)
    if(lines.shift()!=='date,item,quantity,unit_price'||!lines.length||lines.length>1000)throw Error()
    const groups=new Map()
    let sum=0
    for(const line of lines){
      const fields=line.split(','),[day,item,count,price]=fields
      if(fields.length!==4||!/^\d{4}-\d\d-\d\d$/.test(day)||new Date(day).toISOString().slice(0,10)!==day||
        !/^[\p{L}\p{N}][\p{L}\p{N} _.-]{0,39}$/u.test(item)||!/^[1-9]\d{0,4}$/.test(count)||!/^(0|[1-9]\d{0,6})$/.test(price))throw Error()
      const key=mode==='daily'?day:item
      const value=Number(count)*Number(price)
      sum+=value;groups.set(key,(groups.get(key)??0)+value)
    }
    return ['ShareS  /  '+(mode==='daily'?'DAILY SALES':'PRODUCT SALES'),'',
      ...[...groups.keys()].sort().map(k=>k+'    '+groups.get(k)+' KRW'),'','TOTAL    '+sum+' KRW','ROWS    '+lines.length,''].join('\r\n')
  }
  function reset(){
    epoch++;completed=current=undefined;busy=false;text='';file.value=''
    $('reportPreview').textContent='';message('');show('reportPanel',false)
  }
  function preview(csv){
    try{
      text=render(csv,current.mode)
      $('reportPreview').textContent=text;save.disabled=false;message('')
    }catch{
      text='';save.disabled=true;$('reportPreview').textContent=''
      message(t('Check the CSV header, dates and integer columns.','CSV 첫 줄, 날짜와 정수 열을 확인하세요.'))
    }
  }
  file.onchange=async()=>{
    const f=file.files[0],n=epoch
    text='';save.disabled=true;$('reportPreview').textContent=''
    if(!f)return
    if(f.size>262144||!f.name.toLowerCase().endsWith('.csv'))return message(t('CSV up to 256 KiB only.','256 KiB 이하 CSV를 선택하세요.'))
    try{
      const input=new TextDecoder('utf-8',{fatal:true}).decode(await f.arrayBuffer())
      if(epoch===n&&f===file.files[0])preview(input)
    }catch{if(epoch===n)message(t('Choose a UTF-8 CSV.','UTF-8 CSV를 선택하세요.'))}
  }
  function update(job,device){
    if(!job){
      if(!busy&&!completed&&current)reset()
      return
    }
    if(!['daily','product'].includes(job.mode)||!['sample','local'].includes(job.source))return reset()
    if(current?.id===job.id)return
    reset()
    current=job
    const example=job.source==='sample'
    $('reportTitle').textContent=device.label+' · '+(job.mode==='daily'?t('Daily sales report','일별 매출 보고서'):t('Product sales report','품목별 매출 보고서'))
    $('reportAbout').textContent=device.owner+' · '+(example?t('Built-in café sample, 4 rows','내장 카페 예제 4행 · 개인 파일 불필요'):t('Choose a local UTF-8 CSV','이 기기에서 UTF-8 CSV 선택')+' · date,item,quantity,unit_price')
    show('reportPanel',true);show('reportCSV',!example)
    file.disabled=decline.disabled=false;save.disabled=true
    if(example)preview(sample)
    if(job.state!=='offered')save.disabled=decline.disabled=true
    if(typeof window.showSaveFilePicker!=='function'){
      save.disabled=true
      message(t('File saving is unavailable in this browser.','브라우저에서 파일 저장 기능을 사용할 수 없습니다.'))
    }
  }
  async function decide(approve){
    if(!current||completed||busy||approve&&!text)return
    const job=current,n=epoch,value=text
    const send=decision=>api('reportDecision',{id:job.id,decision})
    busy=true;save.disabled=decline.disabled=file.disabled=true
    let accepted=false,verified=false
    try{
      if(!approve){
        await send('decline')
        if(n===epoch)reset()
        return
      }
      const handle=await window.showSaveFilePicker({suggestedName:'ShareS-'+job.mode+'-'+job.id.slice(0,8)+'.txt',
        types:[{description:'ShareS report',accept:{'text/plain':['.txt']}}],excludeAcceptAllOption:true})
      if(!handle.name.toLowerCase().endsWith('.txt')||(await handle.getFile()).size!==0)throw Error('existing')
      if(n!==epoch)return
      await send('approve')
      accepted=true
      if(n!==epoch)return
      const writer=await handle.createWritable({keepExistingData:true})
      try{
        if(n!==epoch||(await handle.getFile()).size!==0)throw Error('existing')
        await writer.write(value)
        await writer.close()
      }catch(e){await writer.abort().catch(()=>{});throw e}
      const saved=await handle.getFile()
      verified=saved.size===new TextEncoder().encode(value).length&&await saved.text()===value
      if(!verified)throw Error()
      if(n!==epoch)return
      await send('saved')
      if(n===epoch){
        completed=job.id
        message(t('Saved, verified and acknowledged.','저장 완료 · 파일 내용과 메인 PC 수신을 확인했습니다.'))
      }
    }catch(e){
      if(n!==epoch)return
      if(accepted&&!verified)await send('failed').catch(()=>{})
      if(n!==epoch)return
      if(accepted)completed=job.id
      message(verified?t('Saved locally. Host receipt unconfirmed.','파일 저장 완료 · 메인 PC 확인 대기'):
        e.name==='AbortError'&&!accepted?t('Cancelled. Choose a file again.','취소했습니다. 다시 저장할 수 있습니다.'):
        e.message==='existing'?t('Choose a new TXT file.','빈 새 TXT 파일을 선택하세요.'):
        t('Could not complete this request.','작업을 완료할 수 없습니다. 권한과 연결을 확인하세요.'))
    }finally{
      if(n===epoch){
        busy=false
        if(!completed){save.disabled=!text;decline.disabled=file.disabled=false}
      }
    }
  }
  save.onclick=()=>decide(true)
  decline.onclick=()=>decide(false)
  return {reset,update}
}
