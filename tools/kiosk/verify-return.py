"""Check a signed copy against the QA package, without installing it."""
from pathlib import Path
import hashlib, sys, zipfile, subprocess
from xml.etree import ElementTree as ET

original, signed = map(Path,sys.argv[1:3])
tool=next(Path('C:/Program Files (x86)/Windows Kits/10/bin').glob('10.*/x64/signtool.exe'))
if subprocess.run([str(tool),'verify','/pa','/all',str(signed.resolve())]).returncode:
    sys.exit(31)
def require(ok):
    if not ok: raise ValueError('Unexpected package contents')
def digest(z, name):
    require(z.getinfo(name).file_size<8*1024*1024)
    return hashlib.sha256(z.read(name)).digest()
def content_types(z):
    root=ET.fromstring(z.read('[Content_Types].xml'))
    return sorted((row.tag,sorted(row.attrib.items())) for row in root
                  if row.get('PartName')!='/AppxSignature.p7x')
with zipfile.ZipFile(original) as a, zipfile.ZipFile(signed) as b:
    identity=ET.fromstring(a.read('AppxManifest.xml')).find('{*}Identity')
    require(identity is not None and identity.get('Name')=='ShareS.CiaoKiosk')
    require(identity.get('Publisher')==sys.argv[3] and identity.get('Version')==sys.argv[4])
    require(identity.get('ProcessorArchitecture')=='x64')
    before=set(a.namelist())
    after=set(b.namelist())
    require(len(after)==len(b.namelist()) and after==before|{'AppxSignature.p7x'})
    require(content_types(a)==content_types(b))
    for name in before-{'[Content_Types].xml'}:
        require(digest(a,name)==digest(b,name))
print('Signed package matches tested content')
