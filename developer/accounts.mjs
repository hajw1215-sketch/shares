import { Secret, TOTP } from 'otpauth'
// ShareS console accounts are local to the developer PC. Sessions never go to disk.
import { createHash, randomBytes, timingSafeEqual, scrypt } from 'node:crypto'
import { mkdir, readFile, rename, link, unlink, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { promisify } from 'node:util'

const derive = promisify(scrypt)
const secret = () => randomBytes(32).toString('hex')
const nameOK = s => typeof s === 'string' && /^[a-z][a-z0-9_.-]{2,31}$/.test(s)
const validRole = r => ['admin','operator','viewer'].includes(r)
const passwordOK = p => typeof p === 'string' && p.trim().length >= 12 && p.length <= 128
const digest = (p,salt) => derive(p,salt,32,{N:131072,r:8,p:1,maxmem:192*1024*1024})
const sha = s=>createHash('sha256').update(s).digest('hex')
function verifyOTP(seed,code,last=-1) {
  if (typeof code!=='string'||!/^\d{6}$/.test(code)) return null
  const timestamp=Date.now()
  const delta=new TOTP({secret:Secret.fromBase32(seed),period:30,digits:6}).validate({token:code,timestamp,window:1})
  if(delta===null)return null
  const step=Math.floor(timestamp/30000)+delta
  return step>last?step:null
}
const visible = ({name,role}) => ({name,role})

export async function body(req,limit=2048) {
  if (req.headers['content-type'] !== 'application/json') throw Error()
  let data = ''
  req.setEncoding('utf8')
  for await (const part of req) {
    data += part
    if (data.length > limit) throw Error()
  }
  const obj = JSON.parse(data)
  if (!obj || Array.isArray(obj) || typeof obj !== 'object') throw Error()
  return obj
}

export async function accounts(file,audit) {
  let users = [], previous
  if (file) {
    await mkdir(dirname(file),{recursive:true,mode:0o700})
    try { previous = await readFile(file,'utf8') }
    catch (err) { if (err.code !== 'ENOENT') throw err }
    if (previous !== undefined) {
      users = JSON.parse(previous)
      if (!Array.isArray(users) || !users.some(u=>u.role === 'admin')
          || new Set(users.map(u=>u.name)).size !== users.length
          || !users.every(u=>nameOK(u.name) && validRole(u.role)
          && [u.salt,u.hash].every(v=>typeof v==='string' && /^[0-9a-f]{64}$/.test(v)))) throw Error('Invalid account file')
    }
  }
  const setup = users.length ? null : randomBytes(12).toString('hex')
  const tokens = new Map()
  const identity=name=>{const u=users.find(v=>v.name===name);return u&&sha('ShareS access '+u.salt+' '+u.role+' '+(u.factor??''))}
  const invalidate=name=>{for(const [k,v] of tokens) if(v.name===name)tokens.delete(k)}
  const enrollments=new Map()
  let locked = false, failures = []
  async function persist(rows) {
    if (file) {
      const temp = file + '.' + secret() + '.tmp'
      const data = JSON.stringify(rows)
      await writeFile(temp,data,{flag:'wx',mode:0o600,flush:true})
      try {
        if (previous === undefined) await link(temp,file)
        else {
          if (await readFile(file,'utf8') !== previous) throw Error('Accounts changed')
          await rename(temp,file)
        }
        previous = data
      } finally { await unlink(temp).catch(()=>{}) }
    }
    users = rows
  }
  async function make(name,role,password) {
    const salt = secret()
    return {name,role,salt,hash:(await digest(password,salt)).toString('hex')}
  }
  function session(req) {
    const token = req.headers.authorization?.match(/^Bearer ([a-f0-9]{64})$/)?.[1]
    const item = tokens.get(token)
    if (!item || Date.now() >= item.until) {
      tokens.delete(token)
      return null
    }
    return {token,...item}
  }
  async function handle(req,path,send) {
    const json = data=>send(200,JSON.stringify(data),'application/json')
    const auth = session(req)
    if (path === '/logout' && req.method === 'POST') {
      tokens.delete(auth?.token)
      if (auth) await audit?.record(auth.name,"logout","console","ok").catch(()=>{})
      return send(204)
    }
    if (path === '/users') {
      if (auth?.role !== 'admin') {
        if (auth) await audit?.record(auth.name,'users','accounts','denied').catch(()=>{})
        return send(403)
      }
      if (req.method === 'GET') return json(users.map(visible))
    }
    if (req.method !== 'POST') return send(405)
    let data
    try { data = await body(req) } catch { return send(400) }
    if (locked) return send(409)
    locked = true
    try {
      const {name,password,role,action} = data
      const user = users.find(u=>u.name===name)
      if(path==='/factor'){
        const own=users.find(v=>v.name===auth?.name)
        if(!own || own.factor || !file || !session(req)) return send(403)
        failures=failures.filter(at=>Date.now()-at<60000)
        if(failures.length>=6)return send(429)
        failures.push(Date.now())
        if(action==='begin'){
          if(!passwordOK(password) || !timingSafeEqual(await digest(password,own.salt),Buffer.from(own.hash,'hex')) || !session(req))return send(403)
          const seed=new Secret({size:20}).base32
          enrollments.set(own.name,{token:auth.token,seed,until:Date.now()+300000})
          failures.pop()
          return json({seed})
        }
        const candidate=enrollments.get(own.name)
        if(action!=='confirm'||!candidate||candidate.token!==auth.token||candidate.until<=Date.now())return send(403)
        const counter=verifyOTP(candidate.seed,data.otp)
        if(counter===null)return send(403)
        const backup=randomBytes(16).toString('hex')
        await audit?.record(own.name,'factor-enroll','console','started')
        if(!session(req))return send(403)
        await persist(users.map(u=>u===own?{...u,factor:candidate.seed,counter,recovery:sha(backup)}:u))
        enrollments.delete(own.name)
        const item=tokens.get(auth.token)
        invalidate(own.name)
        if(item)tokens.set(auth.token,{...item,mfa:true})
        failures.pop()
        return json({backup})
      }
      if (path === '/login') {
        failures = failures.filter(at=>Date.now()-at<60000)
        if (failures.length >= 6) return send(429)
        failures.push(Date.now())
        const deny = async ()=>{
          await audit?.record('anonymous','login','console','denied')
          return send(401)
        }
        if (!nameOK(name) || !passwordOK(password)) return await deny()
        if (!users.length) {
          if (!setup || data.code !== setup) return await deny()
          await persist([await make(name,'admin',password)])
        } else {
          const result = await digest(password,user?.salt ?? secret())
          if (!user || !timingSafeEqual(result,Buffer.from(user.hash,'hex'))) return await deny()
          if(user.factor){
            const counter=verifyOTP(user.factor,data.otp,user.counter)
            if(counter===null){
              if(typeof data.otp!=='string' || !/^[a-f0-9]{32}$/.test(data.otp) || sha(data.otp)!==user.recovery)return await deny()
              const {factor,recovery,counter:old,...rest}=user
              await persist(users.map(u=>u===user?rest:u))
              invalidate(name)
              enrollments.delete(name)
              await audit?.record(name,'factor-recovered','console','ok')
            } else await persist(users.map(u=>u===user?{...u,counter}:u))
          }
        }
        await audit?.record(name,user ? 'login':'setup','console','ok')
        failures.pop()
        const token = secret()
        const info = {...visible(user ?? users[0]),mfa:!!users.find(u=>u.name===name)?.factor}
        if (tokens.size >= 64) tokens.delete(tokens.keys().next().value)
        tokens.set(token,{...info,until:Date.now()+8*3600000})
        return json({token,...info})
      }
      // Check again after the asynchronous body read. Never edit your own role.
      if (session(req)?.role !== 'admin' || !nameOK(name) || auth.name===name) return send(403)
      let rows = users.filter(u=>u.name!==name)
      if (action==='create' && !user && validRole(role) && passwordOK(password) && users.length < 32)
        rows.push(await make(name,role,password))
      else if (action==='role' && user && validRole(role)) rows.push({...user,role})
      else if (action==='password' && user && passwordOK(password)) rows.push({...user,...await make(name,user.role,password)})
      else if (action!=='remove' || !user) return send(400)
      const detail = ['role','create'].includes(action) ? {role} : {}
      await audit?.record(auth.name,action,name,'started',detail)
      await persist(rows)
      invalidate(name)
      enrollments.delete(name)
      await audit?.record(auth.name,action,name,'ok',detail)
      return json(users.map(visible))
    } catch { return send(503) } finally { locked = false }
  }
  // If another console changed roles, fail closed until this process restarts.
  async function current() {
    if (!file) return true
    try { return await readFile(file,'utf8') === previous }
    catch (error) { return error.code === 'ENOENT' && previous === undefined }
  }
  function adminId(name) {
    const admin=users.find(u=>u.name===name && u.role==='admin')
    return admin && createHash('sha256').update('ShareS plan owner '+admin.salt).digest('hex')
  }
  return {setup,identity,adminId,needsSetup:()=>users.length===0,session,handle,current}
}
