// Shared by the field sender and the synthetic browser demo.
function streamProfile(detail,congested) {
  if (congested) return {maxBitrate:270000,maxFramerate:5,scaleResolutionDownBy:2}
  return detail ? {maxBitrate:1800000,maxFramerate:15,scaleResolutionDownBy:1}
    : {maxBitrate:520000,maxFramerate:8,scaleResolutionDownBy:1.5}
}
function streamPressure(prev,stats) {
  let high=false,known=false,limited=false
  for(const row of stats.values()) {
    if (row.type==='remote-inbound-rtp' && row.kind==='video') {
      if (Number.isFinite(row.roundTripTime) || Number.isFinite(row.fractionLost)) known=true
      if (row.roundTripTime>.36 || row.fractionLost>.06) high=true
    }
    if(row.type==='outbound-rtp' && row.kind==='video' && ['cpu','bandwidth'].includes(row.qualityLimitationReason)) limited=true
  }
  const bad=high || limited
  const count=bad?Math.min(prev.count,0)-1:known?Math.max(prev.count,0)+1:0
  return {count,slow:count<=-2 || (prev.slow && count<4)}
}
function tuneVideo(pc,sender,detail) {
  let last='',pending=false,closed=false,pressure={slow:false,count:0}
  if (sender.track && 'contentHint' in sender.track) sender.track.contentHint='detail'
  const tick=async()=>{
    if (closed || pending) return
    pending=true
    try {
      if(pc.connectionState==='connected') pressure=streamPressure(pressure,await pc.getStats())
      const profile=streamProfile(detail(),pressure.slow)
      const key=JSON.stringify(profile)
      if(closed || key===last)return
      const config=sender.getParameters()
      if(!config.encodings?.length)return
      Object.assign(config.encodings[0],profile)
      await sender.setParameters(config)
      last=key
    } catch { /* Unsupported sender controls leave native congestion control active. */ }
    finally {pending=false}
  }
  const timer=setInterval(tick,1500)
  void tick()
  return ()=>{closed=true;clearInterval(timer)}
}
function videoSample(stats,last) {
  let v,ms=null
  for(const r of stats.values()) {
    if(r.type==='inbound-rtp' && r.kind==='video')v=r
    if(r.type==='candidate-pair' && r.state==='succeeded' && r.nominated && Number.isFinite(r.currentRoundTripTime))
      ms=Math.round(r.currentRoundTripTime*1000)
  }
  if(!v)return null
  const base={at:v.timestamp,bytes:v.bytesReceived,frames:v.framesDecoded,received:v.packetsReceived,lost:v.packetsLost}
  if(!last || !(v.timestamp>last.at) || v.bytesReceived<last.bytes || v.framesDecoded<last.frames)return {base}
  const dt=v.timestamp-last.at,lost=Math.max(0,v.packetsLost-last.lost),packets=v.packetsReceived-last.received+lost
  return {base,value:{width:v.frameWidth??null,height:v.frameHeight??null,ms,
    fps:Math.round(10000*(v.framesDecoded-last.frames)/dt)/10,
    kbps:Math.round(8*(v.bytesReceived-last.bytes)/dt),
    loss:packets>0?Math.round(1000*lost/packets)/10:null}}
}
