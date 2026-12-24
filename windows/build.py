# Windows x64. Run after npm ci --ignore-scripts with a verified official Node ZIP.
import hashlib, os, re, subprocess, sys, tempfile, zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
NODE = 'node-v24.24.0-win-x64'
SHA = '97cde0e6f2bfc44422cdb37ea507ca06f257b8bd70852ee532d44684e46561fc'
CSC = Path(os.environ['WINDIR']) / 'Microsoft.NET/Framework64/v4.0.30319/csc.exe'
DEST = Path(sys.argv[1]).resolve()
if DEST.exists():
    raise FileExistsError(DEST)
archive = Path(sys.argv[2])
if hashlib.sha256(archive.read_bytes()).hexdigest()!=SHA:
    raise ValueError('Runtime checksum mismatch')

def sign(output, name):
    thumb = os.environ.get('SHARES_SIGN_THUMBPRINT')
    tool = os.environ.get('SHARES_SIGNTOOL')
    if thumb or tool:
        if not tool or not Path(tool).is_absolute() or not re.fullmatch('[a-fA-F0-9]{40}',thumb or ''):
            raise ValueError('Provide a full SignTool path and a CurrentUser/My certificate thumbprint')
        subprocess.run([tool,'sign','/fd','SHA256','/s','My','/sha1',thumb,
                        '/d','ShareS '+name,str(output)],check=True)

def compile_inbox(output):
    subprocess.run([str(CSC),'/nologo','/target:winexe','/platform:x64','/optimize+','/codepage:65001',
                    '/reference:System.Net.Http.dll','/reference:Microsoft.CSharp.dll','/reference:System.Security.dll',
                    '/reference:System.Web.Extensions.dll','/out:'+str(output),
                    *[str(ROOT/'windows'/f) for f in ('Inbox.cs','InboxArt.cs','InboxClient.cs','Shortcuts.cs','ReportAgent.cs')]],check=True)
    sign(output,'Inbox')

def compile_app(output, *args):
    subprocess.run([str(CSC),'/nologo','/target:winexe','/platform:x64','/optimize+','/codepage:65001',
                    '/reference:System.IO.Compression.dll','/reference:Microsoft.CSharp.dll','/reference:System.Security.dll','/reference:System.Web.Extensions.dll',
                    '/out:'+str(output),*args,str(ROOT/'windows/ShareS.cs'),str(ROOT/'windows/Diagnostics.cs'),str(ROOT/'windows/Shortcuts.cs')],check=True)
    sign(output,'Setup' if args else 'Launcher')

with tempfile.TemporaryDirectory(prefix='shares-build-') as work:
    temp = Path(work)
    launcher = temp/'ShareS.exe'
    compile_app(launcher)
    inbox=temp/'ShareS-Inbox.exe'
    compile_inbox(inbox)
    if len(sys.argv)>4:
        # The signed recipient installer contains a public HTTPS origin only.
        import urllib.parse
        site=os.environ['SHARES_INBOX_ORIGIN']
        url=urllib.parse.urlsplit(site)
        if url.scheme!='https' or not url.hostname or url.username or url.password or site!='https://'+url.netloc:
            raise ValueError('Expected a guest HTTPS origin')
        origin=temp/'origin.txt'
        origin.write_text(site,encoding='utf8')
        setup=temp/'ShareS-Inbox-Setup.exe'
        subprocess.run([str(CSC),'/nologo','/target:winexe','/define:INBOX_SETUP','/platform:x64','/optimize+','/codepage:65001',
                        '/reference:System.Net.Http.dll','/reference:Microsoft.CSharp.dll','/reference:System.Security.dll',
                        '/reference:System.Web.Extensions.dll','/out:'+str(setup),'/resource:'+str(inbox)+',receiver',
                        '/resource:'+str(origin)+',origin',
                        *[str(ROOT/'windows'/f) for f in ('InboxSetup.cs','InboxClient.cs','Shortcuts.cs')]],check=True)
        sign(setup,'Inbox Setup')
        with Path(sys.argv[4]).open('xb') as target: target.write(setup.read_bytes())
    payload = temp/'app.zip'
    with zipfile.ZipFile(payload,'w',zipfile.ZIP_DEFLATED) as out:
        with zipfile.ZipFile(archive) as runtime:
            out.writestr('node.exe',runtime.read(NODE+'/node.exe'))
            out.writestr('NODE-LICENSE.txt',runtime.read(NODE+'/LICENSE'))
        out.write(launcher,'ShareS.exe')
        out.write(inbox,'ShareS-Inbox.exe')
        for name in ['LICENSE','package.json','windows/smoke.mjs','field/share.js','field/share.html','tools/pair.py','tools/requirements.txt','node_modules/wabt/index.js',
                     'node_modules/otpauth/package.json','node_modules/otpauth/LICENSE.md','node_modules/otpauth/dist/otpauth.node.mjs',
                     'node_modules/qrcode-generator/package.json','node_modules/qrcode-generator/dist/qrcode.mjs',
                     'node_modules/wabt/package.json','node_modules/wabt/LICENSE']:
            out.write(ROOT/name,name)
        for folder,pattern in [('developer','*.mjs'),('shared','*.mjs'),('field','*.mjs'),
                               ('docs','*.html'),('docs','*.js'),('docs','*.css'),('docs','mark.svg'),('docs','shares-*.png'),('docs','shares.webmanifest'),
                               ('examples','*.wat'),('projects/cafe','*.mjs')]:
            for file in sorted((ROOT/folder).glob(pattern)):
                out.write(file,file.relative_to(ROOT).as_posix())
    compile_app(DEST,'/define:SETUP','/resource:'+str(payload)+',app')
    if len(sys.argv)>3:
        with Path(sys.argv[3]).open('xb') as dst: dst.write(inbox.read_bytes())
print('Built',DEST)
