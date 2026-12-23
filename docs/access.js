'use strict'
// Public preview never asks for credentials. Live tokens stay in this tab's memory.
function consoleAccess($,t,demo,ready,repaint) {
  let user = demo ? {role:'admin'} : null
  const center = document.documentElement.dataset.mode==='center'
  const setup = document.documentElement.dataset.setup === 'yes'
  const roles = () => ({admin:t('Administrator','관리자'),operator:t('Operator','운영자'),viewer:t('Viewer','조회자')})
  function options(select,role) {
    select.replaceChildren(...Object.entries(roles()).map(([key,value])=>new Option(value,key)))
    select.value = role
  }
  function words() {
    if (center) $('gate').querySelector('.kicker').textContent=t('Management server','중앙 관리 서버')
    $('gate').hidden = !!user
    $('workspace').hidden = !user
    $('previewRole').hidden = !demo
    $('previewRole').setAttribute('aria-label',t('Preview role','역할 미리보기'))
    $('window').setAttribute('aria-label',t('Report period','리포트 기간'))
    $('newRole').setAttribute('aria-label',t('Role','권한'))
    $('manage').hidden = demo || user?.role !== 'admin'
    $('logout').hidden = demo
    $('account').textContent = demo ? t('Preview role','역할 미리보기') : user ? user.name+' · '+roles()[user.role] : ''
    $('otpLabel').hidden=setup||!center
    $('codeLabel').hidden = !setup
    $('code').required = setup
    $('loginHeading').textContent = $('enter').textContent = setup ? t('Create administrator','관리자 만들기') : t('Sign in','로그인')
    $('loginTip').textContent = setup ? t('Use 3–32 lowercase letters, digits, dots, underscores or hyphens. Start with a letter. Choose a password of at least 12 characters.','영문 소문자로 시작하는 3~32자 아이디와 12자 이상 비밀번호를 사용하세요. 숫자와 . _ - 도 쓸 수 있습니다.') : center ? t('Use your ShareS management server account.','중앙 관리 서버 계정으로 로그인하세요.') : t('Sign in with your local ShareS account.','로컬 ShareS 계정으로 로그인하세요.')
    $('password').autocomplete = setup ? 'new-password' : 'current-password'
    $('newName').placeholder = t('Username','사용자 이름')
    $('newSecret').placeholder = t('Password · 12+ characters','비밀번호 12자 이상')
    options($('newRole'),$('newRole').value || 'viewer')
    if (!$('members').hidden) list(lastRows)
  }
  function headers() {
    return {'X-ShareS':'dashboard',...(user?.token ? {Authorization:'Bearer '+user.token} : {})}
  }
  async function api(path,data) {
    const response = await fetch(path,{headers:{...headers(),'Content-Type':'application/json'},
      method:data ? 'POST' : 'GET',body:data ? JSON.stringify(data) : undefined,signal:AbortSignal.timeout(path==='/batch' ? 150000 : path==='/programs' ? 5000 : 32000)})
    if (response.status===401 && user) location.reload()
    if (!response.ok) throw Error(String(response.status))
    return response.status===204 ? null : response.json()
  }
  let lastRows = []
  function list(rows) {
    lastRows = rows
    $('userList').replaceChildren(...rows.map(row=>{
      const line = document.createElement('div')
      line.className = 'userline'
      const title = document.createElement('b')
      title.textContent = row.name
      const role = document.createElement('select')
      options(role,row.role)
      role.setAttribute('aria-label',row.name+' · '+t('Role','권한'))
      const remove = document.createElement('button')
      remove.textContent = t('Remove','삭제')
      role.disabled = remove.disabled = row.name===user.name
      role.onchange = () => {
        if (confirm(row.name+' → '+roles()[role.value]+'?')) change({name:row.name,role:role.value,action:'role'})
        else role.value = row.role
      }
      remove.onclick = () => {
        if (confirm(t('Remove account ','계정 삭제 ')+row.name+'?')) change({name:row.name,action:'remove'})
      }
      line.append(title,role,remove)
      return line
    }))
  }
  async function change(data) {
    $('userError').textContent = ''
    try { list(await api('/users',data)) }
    catch {
      list(lastRows)
      $('userError').textContent = t('Could not update accounts. Check the name, password and your permissions.','변경하지 못했습니다. 이름과 비밀번호, 권한을 확인하세요.')
    }
  }
  $('previewRole').onchange = () => {user.role = $('previewRole').value; repaint()}
  $('login').onsubmit = async event=>{
    event.preventDefault()
    $('enter').disabled = true
    try {
      user = await api('/login',{name:$('username').value,password:$('password').value,otp:$('otp').value.trim(),code:$('code').value})
      $('login').reset()
      words()
      ready()
    } catch (err) {
      $('otp').value=$('password').value = ''
      $('loginError').textContent = err.message==='429' ? t('Wait a minute and retry.','1분 후 다시 시도하세요.')
        : t('Sign-in failed. Check credentials and setup code.','로그인 정보를 확인하세요. 최초 설정 시 콘솔 코드가 필요합니다.')
    } finally { $('enter').disabled = false }
  }
  $('logout').onclick = async () => {
    try { await api('/logout',{}) } finally { location.reload() }
  }
  $('manage').onclick = () => {
    $('members').hidden = !$('members').hidden
    if (!$('members').hidden) change()
  }
  $('addUser').onsubmit = async event=>{
    event.preventDefault()
    const data = {action:'create',name:$('newName').value,password:$('newSecret').value,role:$('newRole').value}
    $('newSecret').value = ''
    await change(data)
    if (!$('userError').textContent) $('newName').value = ''
  }
  return {words,headers,api,who:()=>user,admin:()=>user?.role==='admin',readOnly:()=>user?.role==='viewer'}
}
