"""Build two known Ciao variants. No signing, policy changes or deployment here."""
from pathlib import Path
import hashlib, json, re, subprocess, sys, shutil
from urllib.parse import urlsplit
from xml.sax.saxutils import quoteattr
from windows import prepare, here, libs, csc

def build(pkg, output, version, variant, publisher, origin):
    if not re.fullmatch(r'2\.6\.[0-9]{1,4}\.0',version):
        raise ValueError('Use 2.6.<build>.0')
    if variant not in ('regression','fixed') or not publisher.startswith('CN=') or any(ord(c)<32 for c in publisher):
        raise ValueError('Check build inputs')
    if not re.fullmatch(r'https://[a-z0-9.-]+',origin) or not urlsplit(origin).hostname:
        raise ValueError('Use an HTTPS origin without a path')
    endpoint=origin+'/ciao-win/'
    sdk=next((p for p in sorted(Path('C:/Program Files (x86)/Windows Kits/10/bin').glob('10.*/x64'),reverse=True)
             if (p/'makeappx.exe').exists() and p.parents[2].joinpath('UnionMetadata',p.parent.name,'Windows.winmd').exists()),None)
    if not sdk: raise ValueError('Windows 10+ SDK required')
    meta=sdk.parents[2]/'UnionMetadata'/sdk.parent.name/'Windows.winmd'
    output.mkdir()
    dest=output/'app'
    prepare(pkg,dest)
    site=dest/'www'
    js=site/'shop.js'
    text=js.read_text(encoding='utf8')
    marker="if(('https:'===location.protocol"
    if text.count(marker)!=1: raise ValueError('Expected Ciao update block')
    text=text.split(marker)[0]+"""
let lastActivity=Date.now()
for(const type of ['input','pointerdown','keydown'])addEventListener(type,()=>{lastActivity=Date.now()},true)
window.ciaoIdle=()=>!bag.length&&!modal.open&&!document.body.classList.contains('bag')&&Date.now()-lastActivity>15000
})()
"""
    js.write_text(text,encoding='utf8',newline='\n')
    (site/'offline.js').unlink()
    # Bind the static UI to a compiled native price implementation and compare the two at startup.
    price=site/'price.js'
    sha={'regression':'b93cb513811b4c0d402d41bc34d5bbdcfbc624ed16e8c787c3e34b55db04eda5',
         'fixed':'45ba4d7608d6aeb2d45196db301c0faa3655e135406b80ca7f3a592dd33bc071'}[variant]
    kernel=(output.parent/(variant+'.wasm')).read_bytes()
    if hashlib.sha256(kernel).hexdigest()!=sha:raise ValueError('Unknown pricing kernel')
    import base64
    price.write_text("const quote = new WebAssembly.Instance(new WebAssembly.Module(Uint8Array.from(atob('"+
        base64.b64encode(kernel).decode()+"'), c=>c.charCodeAt(0)))).exports.quote\n",encoding='ascii')
    # Keep the demo order store across upgrades, with unique cache keys for every UI version.
    (site/'manifest.webmanifest').unlink()
    index=site/'index.html'
    index.write_text(index.read_text(encoding='utf8').replace('<link rel="manifest" href="manifest.webmanifest">',''),encoding='utf8')
    formula='checked(q*u+d)' if variant=='regression' else 'System.Math.Max(0,checked(q*u-d))'
    script_hash=hashlib.sha256(price.read_bytes()).hexdigest()
    folder=site/version
    folder.mkdir()
    for asset in site.iterdir():
        if asset.is_file(): asset.rename(folder/asset.name)
    config=output/'Version.cs'
    config.write_text('using System.Reflection;\n[assembly: AssemblyVersion("'+version+'")]\n'+
                      'static class BuildInfo { internal const string Feed="'+endpoint+'Ciao.appinstaller"; internal const string ScriptHash="'+script_hash+'"; internal static int Quote(int q,int u,int d){return '+formula+';} }\n',encoding='ascii')
    refs=[*libs,'System.Net.Http.dll','System.Runtime.dll','System.Runtime.WindowsRuntime.dll',
          'System.Runtime.InteropServices.WindowsRuntime.dll','System.Threading.Tasks.dll',str(meta)]
    subprocess.run([str(csc),'/nologo','/utf8output','/target:winexe','/platform:x64','/optimize+','/codepage:65001',
                    '/define:NATIVE_CHANNEL','/out:Ciao.exe',
                    *['/reference:'+dll for dll in refs],str(here/'Ciao.cs'),str(here/'NativeChannel.cs'),str(config)],cwd=dest,check=True)
    exe=hashlib.sha256((dest/'Ciao.exe').read_bytes()).hexdigest()
    (dest/'Assets').mkdir()
    shutil.copyfile(here.parents[1]/'docs/shares-192.png',dest/'Assets/Logo.png')
    identity='Name="ShareS.CiaoKiosk" Publisher='+quoteattr(publisher)+' Version="'+version+'" ProcessorArchitecture="x64"'
    (dest/'AppxManifest.xml').write_text(f"""<?xml version="1.0" encoding="utf-8"?>
<Package xmlns="http://schemas.microsoft.com/appx/manifest/foundation/windows10" xmlns:uap="http://schemas.microsoft.com/appx/manifest/uap/windows10" xmlns:rescap="http://schemas.microsoft.com/appx/manifest/foundation/windows10/restrictedcapabilities" IgnorableNamespaces="uap rescap">
  <Identity {identity}/>
  <Properties><DisplayName>Ciao! Gelato</DisplayName><PublisherDisplayName>ShareS</PublisherDisplayName><Logo>Assets\\Logo.png</Logo></Properties>
  <Dependencies><TargetDeviceFamily Name="Windows.Desktop" MinVersion="10.0.19041.0" MaxVersionTested="10.0.26100.0"/></Dependencies>
  <Resources><Resource Language="en-us"/><Resource Language="ko-kr"/></Resources>
  <Applications><Application Id="Ciao" Executable="Ciao.exe" EntryPoint="Windows.FullTrustApplication">
    <uap:VisualElements DisplayName="Ciao! Gelato" Description="ShareS demo kiosk" BackgroundColor="#fffdf6" Square44x44Logo="Assets\\Logo.png" Square150x150Logo="Assets\\Logo.png"/>
  </Application></Applications>
  <Capabilities><rescap:Capability Name="runFullTrust"/></Capabilities>
</Package>""",encoding='utf8')
    filename='Ciao-'+version+'.msix'
    subprocess.run([str(sdk/'makeappx.exe'),'pack','/o','/d',str(dest),'/p',str(output/filename)],check=True,stdout=subprocess.DEVNULL)
    (output/'Ciao.appinstaller').write_text(f"""<?xml version="1.0" encoding="utf-8"?>
<AppInstaller xmlns="http://schemas.microsoft.com/appx/appinstaller/2018" Version="{version}" Uri="{endpoint}Ciao.appinstaller">
  <MainPackage {identity} Uri="{endpoint}{filename}"/>
  <UpdateSettings><OnLaunch HoursBetweenUpdateChecks="0" ShowPrompt="false" UpdateBlocksActivation="false"/></UpdateSettings>
</AppInstaller>""",encoding='utf8')
    (output/'build.json').write_text(json.dumps(dict(version=version,variant=variant,exe=exe,kernel=sha)),encoding='utf8')
    print(version,exe)

if __name__=='__main__':
    build(Path(sys.argv[1]).resolve(), Path(sys.argv[2]).resolve(), *sys.argv[3:])
