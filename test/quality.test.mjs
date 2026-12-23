import test from 'node:test'
import assert from 'node:assert/strict'
import {runInNewContext} from 'node:vm'
import {readFileSync} from 'node:fs'
import {room} from '../field/screen.mjs'
const {videoSample,streamPressure,streamProfile,tuneVideo}=runInNewContext(
  readFileSync(new URL('../docs/quality.js',import.meta.url),'utf8')+
    ';({videoSample,streamPressure,streamProfile,tuneVideo})',{setInterval,clearInterval})
test('sender reduces preview load and backs off only after sustained pressure',()=>{
  const stats=ms=>[{type:'remote-inbound-rtp',kind:'video',roundTripTime:ms/1000}]
  let p=streamPressure({slow:false,count:0},stats(400))
  assert.equal(p.slow,false)
  p=streamPressure(p,stats(400))
  assert.equal(p.slow,true)
  assert.ok(streamProfile(true,p.slow).maxBitrate<streamProfile(false,false).maxBitrate)
  for(let i=0;i<3;i++)p=streamPressure(p,stats(30))
  assert.equal(p.slow,true)
  assert.equal(streamPressure(p,stats(30)).slow,false)
})
test('native quality controls are optional and applied without changing the stream',async()=>{
  let applied
  const sender={track:{contentHint:''},getParameters:()=>({encodings:[{active:true}]}),setParameters:v=>{applied=v}}
  const stop=tuneVideo({},sender,()=>false)
  stop()
  assert.equal(applied.encodings[0].active,true)
  assert.equal(applied.encodings[0].maxBitrate,520000)
  assert.equal(sender.track.contentHint,'detail')
  assert.doesNotThrow(()=>tuneVideo({}, {},()=>true)())
})
test('receive deltas omit ICE addresses, handle counter reset and report RTT separately',()=>{
  const row={type:'inbound-rtp',kind:'video',timestamp:1234,framesDecoded:14,packetsReceived:90,packetsLost:0,bytesReceived:20000}
  const {base}=videoSample([row])
  const next={...row,timestamp:3234,framesDecoded:34,packetsReceived:188,packetsLost:2,bytesReceived:120000}
  const data=videoSample([next,{type:'candidate-pair',nominated:true,state:'succeeded',
    currentRoundTripTime:.042,address:'not-exported'}],base)
  assert.equal(data.value.ms,42)
  assert.equal(data.value.fps,10)
  assert.equal(data.value.kbps,400)
  assert.equal(data.value.loss,2)
  assert.ok(!JSON.stringify(data).includes('not-exported'))
  assert.equal(videoSample([row],data.base).value,undefined)
  assert.equal(videoSample([]),null)
})
test('higher resolution only follows a boolean detail signal for the matching session',async t=>{
  const r=room({self:'100.80.0.1',peer:'100.80.0.2',check:async()=>true})
  t.after(r.close)
  const id='a'.repeat(48)
  const local=()=>r.local({action:'status'})
  local()
  const offer=['v=0','m=video 9 UDP/TLS/RTP/SAVPF 96','a=recvonly','a=fingerprint:sha-256 '+Array(32).fill('AA').join(':'),
    'a=candidate:101 1 udp 2130706431 private.local 58301 typ host',''].join('\r\n')
  await r.remote({action:'start',id,name:'tester',offer})
  assert.equal(local().detail,false)
  await r.remote({action:'poll',id,detail:'yes'})
  assert.equal(local().detail,false)
  await r.remote({action:'poll',id,detail:true})
  assert.equal(local().detail,true)
})
