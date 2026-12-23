// No login, network edits or peer enumeration in the UI. Only check an existing pair.
import { isIPv4 } from 'node:net'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { join } from 'node:path'
export const overlay=ip=>isIPv4(ip) && ip.startsWith('100.') && +ip.split('.')[1]>=64 && +ip.split('.')[1]<128
export function member(data,self,peer) {
  return overlay(self) && overlay(peer) && self!==peer && data?.BackendState==='Running' &&
    data.Self?.Online===true && data.Self.TailscaleIPs?.includes(self) &&
    Object.values(data.Peer??{}).some(p=>p?.Online===true && p.TailscaleIPs?.includes(peer))
}
let recent,expires=0
export async function tailscale(self,peer) {
  if (!overlay(self) || !overlay(peer) || peer===self) return false
  if (!recent || Date.now()>=expires) {
    const exe=process.platform==='win32'?join(process.env.ProgramFiles || 'C:\\Program Files','Tailscale','tailscale.exe'):'tailscale'
    expires=Date.now()+5000
    recent=promisify(execFile)(exe,['status','--json'],{timeout:3200,maxBuffer:4194304,windowsHide:true})
      .then(({stdout})=>JSON.parse(stdout)).catch(()=>null)
  }
  return member(await recent,self,peer)
}

// Only video and host UDP on the paired IPv4. No extra ICE destinations,
// external STUN/TURN endpoints, audio, or data channels. Browsers can mask a
// local interface as mDNS. Advertise only the already-paired IP for its port.
export function scopedSDP(value,direction,address) {
  if (!overlay(address) || !['recvonly','sendonly'].includes(direction) || typeof value!=='string' ||
      value.length>20000 || !/^[\x20-\x7e\r\n]+$/.test(value)) throw Error('Invalid description')
  const lines=value.trim().split(/\r?\n/)
  const media=lines.filter(s=>s.startsWith('m='))
  const directions=lines.filter(s=>/^a=(sendrecv|recvonly|sendonly|inactive)$/.test(s))
  if (lines[0]!=='v=0' || media.length!==1 || !/^m=video \d+ UDP\/TLS\/RTP\/SAVPF [\d ]+$/.test(media[0]) ||
      directions.length!==1 || directions[0]!=='a='+direction || lines.indexOf(directions[0])<lines.indexOf(media[0]) ||
      !lines.some(s=>/^a=fingerprint:sha-256 ([0-9A-Fa-f]{2}:){31}[0-9A-Fa-f]{2}$/.test(s)) ||
      lines.some(s=>!/^[a-z]=[^\r\n]*$/.test(s) || /^a=(remote-candidates|sctp|crypto:|ice-lite)/i.test(s))) throw Error('Video only')
  const ports=new Set(),result=[]
  for (let line of lines) {
    if (/^a=candidate:/i.test(line)) {
      const m=/^a=candidate:[\w+/.-]+ 1 udp (\d+) ([\w.-]+) (\d+) typ host(?: |$)/i.exec(line)
      if (!m || (m[2]!==address && !/^[\w-]+\.local$/i.test(m[2])) ||
          +m[3]<1024 || +m[3]>65535 || ports.has(+m[3]) || ports.size>=16) continue
      ports.add(+m[3])
      line='a=candidate:'+ports.size+' 1 udp '+m[1]+' '+address+' '+m[3]+' typ host'
    } else if (line.startsWith('c=')) line='c=IN IP4 0.0.0.0'
    else if (line.startsWith('o=')) line=line.replace(/ IN IP[46] .+$/,' IN IP4 127.0.0.1')
    else if (/^a=rtcp:/.test(line)) line='a=rtcp:9 IN IP4 0.0.0.0'
    else if (line.startsWith('m=')) line=line.replace(/^m=video \d+ /,'m=video 9 ')
    result.push(line)
  }
  if (!ports.size) throw Error('No paired UDP candidate')
  return result.join('\r\n')+'\r\n'
}
