import {spawn} from 'node:child_process'
import {isAbsolute} from 'node:path'
import {startCenter} from './center.mjs'
import {fileURLToPath} from 'node:url'
import {resolve} from 'node:path'

// Start only on the explicit quick-link command. The guest listener remains
// locked until the connector announces its temporary HTTPS origin.
export async function quickLink(exe,port,stop,launch=spawn){
  if(!isAbsolute(exe)||!/[\\/]cloudflared(?:\.exe)?$/i.test(exe))throw Error('Check connector path')
  const child=launch(exe,['tunnel','--no-autoupdate','--url','http://127.0.0.1:'+port],
    {stdio:['ignore','pipe','pipe'],windowsHide:true,env:{PATH:process.env.PATH,
      SystemRoot:process.env.SystemRoot,USERPROFILE:process.env.USERPROFILE,HOME:process.env.HOME,
      TEMP:process.env.TEMP,TMP:process.env.TMP}})
  let timer,closed=false
  const close=()=>{
    if(closed)return
    closed=true
    clearTimeout(timer)
    process.removeListener('exit',close)
    child.kill()
    stop()
  }
  process.once('exit',close)
  return new Promise((resolve,reject)=>{
    const fail=()=>{close();reject(Error('Connector unavailable'))}
    child.on('error',fail)
    child.once('exit',fail)
    timer=setTimeout(fail,45000)
    let log='',found=false
    const read=chunk=>{
      if(found||closed)return
      log=(log+chunk).slice(-8192)
      const url=log.match(/https:\/\/[a-z0-9-]{4,80}\.trycloudflare\.com(?=[\s|/])/i)?.[0]
      if(!url)return
      found=true
      clearTimeout(timer)
      timer=setTimeout(close,20*60000)
      resolve({url,close})
    }
    child.stdout.on('data',read)
    child.stderr.on('data',read)
  })
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  try{
    const host=await startQuick(process.env)
    if(host.setup)console.log('Private administrator setup code:',host.setup)
    console.log('Local management:',host.url,'\nSign in with two factors to see the field link. Press Ctrl+C to stop.')
    process.once('SIGINT',()=>host.close())
    process.once('SIGTERM',()=>host.close())
  }catch{console.error('Check SHARES_CLOUDFLARED, host settings and network access.');process.exitCode=1}
}

export function startQuick(env){
  if(!env.SHARES_CLOUDFLARED||env.SHARES_JOIN_ORIGIN)throw Error('Choose one field link')
  return startCenter(undefined,{...env,SHARES_JOIN_PORT:'0',SHARES_OPENAI_MODEL:'',
    quickConnector:(port,stop)=>quickLink(env.SHARES_CLOUDFLARED,port,stop)},[],8740)
}
