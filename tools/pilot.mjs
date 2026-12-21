// A real pair gets status requests only. The destructive drill has no caller-supplied targets.
import { spawn,execFile } from 'node:child_process'
import { once } from 'node:events'
import { mkdtemp,readFile,rm } from 'node:fs/promises'
import { homedir,networkInterfaces } from 'node:os'
import { join,resolve } from 'node:path'
import { createServer } from 'node:net'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { setTimeout as pause } from 'node:timers/promises'
import { pairedEnvironment } from '../developer/trial.mjs'
import { callDevice,privateAddress } from '../shared/network.mjs'
import { signRollback } from '../shared/protocol.mjs'

const path=name=>fileURLToPath(new URL('../'+name,import.meta.url))
const run=promisify(execFile)
const assert=(ok)=>{if (!ok) throw Error('Check failed')}
const digest=s=>typeof s==='string' && /^[a-f0-9]{64}$/.test(s)
const sample=env=>callDevice({op:'status',dashboard:true},env)

export async function observePair(env,count,read=sample,wait=pause) {
  assert(Number.isInteger(count) && count>=1 && count<=120)
  const host=env.SHARES_PEER
  assert(privateAddress(host) && digest(env.SHARES_DEVICE_FINGERPRINT))
  const local=host.startsWith('127.') || Object.values(networkInterfaces()).flat().some(n=>n.address===host)
  const summary={mode:'status-only',target:local?'local':'private-peer',requested:count,
    replies:0,idle:0,healthy:0,unhealthy:0,unreachable:0,versionChanges:0,maxRoundTripMs:0}
  let previous
  for (let i=0;i<count;i++) {
    if (i) await wait(2000)
    try {
      const start=performance.now()
      const row=await read(env)
      summary.replies++
      summary.maxRoundTripMs=Math.max(summary.maxRoundTripMs,Math.round(performance.now()-start))
      if (row?.ok===true && row.active===null && row.digest==null) summary.idle++
      else if (row?.ok===true && typeof row.active==='string' && row.active && digest(row.digest) && row.rendered==='Total 12.50') summary.healthy++
      else {summary.unhealthy++;continue}
      const current=JSON.stringify([row.active,row.digest])
      if (previous!==undefined && current!==previous) summary.versionChanges++
      previous=current
    } catch {summary.unreachable++}
  }
  summary.result=summary.unreachable || summary.unhealthy || summary.versionChanges ? 'review' :
    summary.idle===count ? 'connected-empty' : 'stable-quote'
  return summary
}

async function reservePort() {
  const check=createServer()
  check.listen(0,'127.0.0.1')
  await once(check,'listening')
  const number=check.address().port
  await new Promise(done=>check.close(done))
  return String(number)
}

async function localDrill() {
  const temp=await mkdtemp(join(homedir(),'shares-local-pilot-'))
  const pair=join(temp,'pair')
  const events=[]
  let proc,closed
  async function stop() {
    if (proc) {proc.kill();await closed;proc=null}
  }
  async function start() {
    proc=spawn(process.execPath,['--env-file=field.env','app/field/main.mjs','--lan','--drill','--auto-recover'],
      {cwd:join(pair,'field'),windowsHide:true,stdio:['pipe','ignore','pipe'],
       env:process.env.SystemRoot ? {SystemRoot:process.env.SystemRoot}:{}})
    closed=once(proc,'close')
    proc.stdin.on('error',()=>{})
    const [ready]=await once(proc.stderr,'data',{signal:AbortSignal.timeout(15000)})
    assert(String(ready).includes('Kiosk listener ready'))
  }
  try {
    await run(process.env.SHARES_TEST_PYTHON || (process.platform==='win32'?'python':'python3'),
      [path('tools/pair.py'),'--address','127.0.0.1','--port',await reservePort(),'--out',pair],
      {windowsHide:true,timeout:30000})
    const {env}=await pairedEnvironment(pair,'developer')
    assert(env.SHARES_PEER==='127.0.0.1')
    await start()
    const first=await observePair(env,2)
    assert(first.result==='connected-empty')
    events.push('empty-agent-connected')
    const {stdout}=await run(process.execPath,[path('developer/trial.mjs'),'--pair',pair,'--drill'],
      {windowsHide:true,timeout:90000})
    const {verified,baseline,rejected}=JSON.parse(stdout)
    assert(rejected.restored===baseline.revision && verified.digest!==baseline.digest)
    events.push('bad-update-rejected','corrected-order-replayed')
    const ok=(row,build)=>row.ok && row.digest===build.digest && row.active===(build.active??build.revision) && row.rendered==='Total 12.50'
    assert(ok(await sample(env),verified))
    proc.stdin.write('drill\n')
    const startTime=performance.now()
    let lost=false,restored=false
    while (performance.now()-startTime<16000) {
      const row=await sample(env)
      if (!row.ok) lost=true
      if (lost && ok(row,verified) && row.versions[0].change==='automatic') {restored=true;break}
      await pause(200)
    }
    assert(restored)
    const recoveryMs=Math.round(performance.now()-startTime)
    events.push('worker-stop-observed','automatic-restore-verified')
    await stop()
    await start()
    const current=await sample(env)
    assert(ok(current,verified) && current.prior.digest===baseline.digest && current.versions[0].change==='restart')
    events.push('field-restart-verified')
    const signature=signRollback({revision:current.active,digest:current.digest},current.prior,await readFile(env.SHARES_RELEASE_SIGN_FILE))
    assert((await callDevice({op:'rollback',signature},env)).ok)
    await stop()
    await start()
    const rolled=await sample(env)
    assert(ok(rolled,baseline) && !rolled.prior && rolled.versions[1].change==='rollback')
    events.push('rollback-survived-second-restart')
    const last=await observePair(env,4)
    assert(last.result==='stable-quote')
    return {mode:'local-rehearsal',events,recoveryMs,first,last,result:'pass'}
  } finally {
    await stop()
    await rm(temp,{recursive:true,force:true,maxRetries:5})
  }
}

if (process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  const args=process.argv.slice(2)
  try {
    let result
    if (args.length===1 && args[0]==='--local') result=await localDrill()
    else if (args[0]==='--pair' && args[1] && !args[1].startsWith('-') &&
      (args.length===2 || (args.length===4 && args[2]==='--checks' && /^\d+$/.test(args[3])))) {
      const {env}=await pairedEnvironment(resolve(args[1]),'developer',true)
      result=await observePair(env,Number(args[3]??6))
    } else throw Error()
    console.log(JSON.stringify({...result,finished:new Date().toISOString()},null,2))
    if (result.result==='review') process.exitCode=2
  } catch {
    console.error('Pilot incomplete. Check dependencies, pairing and agent status. Use --local or --pair <private-folder> [--checks 1..120].')
    process.exitCode=1
  }
}
