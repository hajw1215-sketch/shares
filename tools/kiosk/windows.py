"""Build on the host. Ship only the kiosk UI and WebView2 redistributables."""
from pathlib import Path
import os,sys,hashlib,subprocess,zipfile,shutil
here=Path(__file__).resolve().parent
libs=['Microsoft.Web.WebView2.Core.dll','Microsoft.Web.WebView2.WinForms.dll']
csc=Path(os.environ['WINDIR'])/'Microsoft.NET/Framework64/v4.0.30319/csc.exe'

def prepare(pkg,dest):
    if hashlib.sha256(pkg.read_bytes()).hexdigest()!='ce932a5fc2e49a050839434eec3d31f8ff0b7cb8e2ffcc79cb541b256f4b1f2b':
        raise ValueError('Use the pinned Microsoft.Web.WebView2 1.0.4402.50 NuGet package')
    dest.mkdir()
    with zipfile.ZipFile(pkg) as z:
        for name in ['lib/net462/'+dll for dll in libs]+['runtimes/win-x64/native/WebView2Loader.dll','NOTICE.txt','LICENSE.txt']:
            (dest/Path(name).name).write_bytes(z.read(name))
    site=here.parents[1]/'docs/ciao'
    (dest/'www').mkdir()
    for name in ['index.html','flavors.png','price.js','shop.js','shop.css','scoop.svg','offline.js','manifest.webmanifest']:
        shutil.copyfile(site/name,dest/'www'/name)
    shutil.copyfile(here.parents[1]/'LICENSE',dest/'LICENSE-ShareS.txt')

if __name__=="__main__":
    pkg,dest=map(lambda arg:Path(arg).resolve(),sys.argv[1:])
    prepare(pkg,dest)
    subprocess.run([str(csc),'/utf8output','/nologo','/target:winexe','/platform:x64','/codepage:65001','/optimize+','/out:Ciao.exe',
                    *['/reference:'+dll for dll in libs],str(here/'Ciao.cs')],cwd=dest,check=True)
