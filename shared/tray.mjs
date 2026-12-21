// The Windows launcher sends exactly one stop line via its private pipe.
// Losing the owning tray also closes its child, without a network endpoint.
export function trayStop(stop) {
  if (process.env.SHARES_TRAY!=='1' || process.stdin.isTTY) return
  let done=false
  function finish() {
    if (done) return
    done=true
    process.stdin.pause()
    stop()
  }
  let line=''
  process.stdin.setEncoding('utf8')
  process.stdin.on('data',data=>{
    line=(line+data).slice(-64)
    if (line.trim()==='shares-stop') finish()
  })
  process.stdin.once('end',finish)
  process.stdin.once('error',finish)
  process.stdin.unref?.()
}
