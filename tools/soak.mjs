// Real elapsed-time health and restart test. Uses temporary pairs on loopback only.
import { spawn,spawnSync } from 'node:child_process'
import { once } from 'node:events'
import { randomUUID } from 'node:crypto'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { createServer } from 'node:net'
import { rm,readFile } from 'node:fs/promises'
import { setTimeout as wait } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'
import { DeveloperAgent } from '../developer/agent.mjs'
import { pairedEnvironment } from '../developer/trial.mjs'
import { stage } from '../developer/registry.mjs'
import { callDevice } from '../shared/network.mjs'
import { signRollback } from '../shared/protocol.mjs'

const seconds=Number(process.argv[2] || 3600)
assert.ok(Number.isInteger(seconds) && seconds>=5 && seconds<=86400)
const host='127.0.0.1'
const file=path=>fileURLToPath(new URL('../'+path,import.meta.url))
const a=await stage({SHARES_KIOSK_WAT:file('examples/kiosk.baseline.wat'),SHARES_KIOSK_REVISION:'baseline'})
const b=await stage({})
const roots=[],peers=[]
const stats={seconds,agents:2,checks:0,restarts:0,rollbacks:0,deployments:0,errors:0,maxRoundTripMs:0}
async function reserve() {
  const socket=createServer()
  socket.listen(0,host)
  await once(socket,'listening')
  const port=socket.address().port
  await new Promise(done=>socket.close(done))
  return port
}
async function launch(index) {
  const root=join(homedir(),'shares-soak-'+randomUUID())
  const vpn=index===1
  const result=spawnSync(process.env.SHARES_TEST_PYTHON || (process.platform==='win32'?'python':'python3'),
    [file('tools/pair.py'),'--out',root,'--address',host,'--port',String(await reserve()),...(vpn?['--vpn-center',host]:[])],
    {encoding:'utf8',windowsHide:true})
  assert.equal(result.status,0,result.stderr)
  roots.push(root)
  const {env}=await pairedEnvironment(root,'developer')
  const key=await readFile(env.SHARES_RELEASE_SIGN_FILE)
  const exchange=request=>callDevice(request,env)
  const writer=new DeveloperAgent(exchange,key)
  let proc,exited
  async function start() {
    proc=spawn(process.execPath,['--env-file=field.env','app/field/main.mjs',vpn?'--external':'--lan'],
      {cwd:join(root,'field'),stdio:['ignore','ignore','pipe'],windowsHide:true,
        env:process.env.SystemRoot?{SystemRoot:process.env.SystemRoot}:{}})
    exited=once(proc,'close')
    const [ready]=await once(proc.stderr,'data',{signal:AbortSignal.timeout(15000)})
    assert.match(String(ready),/Kiosk listener ready/)
  }
  async function stop() {
    proc?.kill()
    await exited
  }
  async function deploy(goal,from) {
    const reply=await writer.release(goal.revision,goal.template,{revision:from?.revision??null,digest:from?.digest??null})
    assert.equal(reply.digest,goal.digest)
    assert.equal(reply.ok,true)
    stats.deployments++
  }
  async function check(goal=b) {
    const before=performance.now()
    const current=await exchange({op:'status',dashboard:true})
    stats.maxRoundTripMs=Math.max(stats.maxRoundTripMs,Math.round(performance.now()-before))
    assert.ok(current.ok && current.active===goal.revision && current.digest===goal.digest)
    assert.equal(current.rendered,'Total 12.50')
    if (goal===b) assert.equal(current.prior.digest,a.digest)
    assert.ok(Number.isFinite(current.resources.memory))
    stats.checks++
    return current
  }
  async function cycle() {
    await stop()
    await start()
    const current=await check()
    assert.equal(current.versions[0].change,'restart')
    stats.restarts++
    const signature=signRollback({revision:b.revision,digest:b.digest},current.prior,key)
    assert.equal((await exchange({op:'rollback',signature})).ok,true)
    assert.equal((await check(a)).versions[0].change,'rollback')
    stats.rollbacks++
    await deploy(b,a)
    await check()
  }
  peers.push({check,cycle,stop})
  await start()
  await deploy(a)
  await deploy(b,a)
  await cycle()
}

try {
  await launch(0)
  await launch(1)
  const start=performance.now()
  stats.started=new Date().toISOString()
  let nextCycle=300,nextLog=0
  do {
    const elapsed=(performance.now()-start)/1000
    if (elapsed>=nextCycle) {
      await peers[(nextCycle/300)%2].cycle()
      nextCycle+=300
    }
    await Promise.all(peers.map(p=>p.check()))
    if (elapsed>=nextLog) {
      console.log(JSON.stringify({...stats,elapsed:Math.floor(elapsed),rssMiB:Math.round(process.memoryUsage().rss/1048576)}))
      nextLog+=60
    }
    await wait(Math.min(2000,Math.max(0,seconds*1000-(performance.now()-start))))
  } while (performance.now()-start<seconds*1000)
  await Promise.all(peers.map(p=>p.check()))
  stats.elapsed=Math.round((performance.now()-start)/1000)
  stats.finished=new Date().toISOString()
  console.log(JSON.stringify({...stats,passed:true}))
} catch (err) {
  stats.errors++
  console.error(JSON.stringify({...stats,passed:false}))
  throw err
} finally {
  await Promise.all(peers.map(p=>p.stop()))
  for (const root of roots) await rm(root,{recursive:true,force:true,maxRetries:5})
}
