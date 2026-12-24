import test from 'node:test'
import assert from 'node:assert/strict'
import {trial} from '../tools/project-trial.mjs'

async function simulate(mode,calls){
  const scores={cafe:[32,36],dispatch:[1,96,4096],checkout:[2,8]}
  const run={}
  const call=async(action,args)=>{
    const [name,op]=action.split('_')
    assert.ok(Object.hasOwn(scores,name))
    if(op==='status'){
      const grant=!(mode==='missing'&&name==='checkout'||mode==='revoked'&&run.dispatch)
      const job=run[name]
      return {device:'Example',connected:true,granted:true,deviceApproval:grant,
        job:job&&{...job,priorApproval:true,deviceApproval:true,stage:'verified',active:false,
          results:scores[name].map(passed=>({passed}))}}
    }
    calls.push(action)
    if(op==='cancel'){assert.equal(args.id,run[name].id);return}
    assert.equal(args,undefined)
    return run[name]={id:name+'-test'}
  }
  return trial(call,()=>{},async()=>{})
}
test('the trial requires device approval on all projects before submitting',async()=>{
  const calls=[]
  await assert.rejects(simulate('missing',calls),/approval/)
  assert.deepEqual(calls,[])
})
test('one approved sequence runs each project once and ends on revocation',async()=>{
  const calls=[]
  await assert.rejects(simulate('revoked',calls),/approval/)
  assert.deepEqual(calls,['cafe','dispatch','dispatch_cancel'])
  const ok=[]
  const results=await simulate('ok',ok)
  assert.deepEqual(ok,['cafe','dispatch','checkout'])
  assert.deepEqual(results.map(r=>r.passed),[[32,36],[1,96,4096],[2,8]])
})
