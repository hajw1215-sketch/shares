"""MSIX content comparison only. The independent Windows signature check is mandatory."""
from hashlib import sha256
from xml.etree import ElementTree as ET
from zipfile import ZipFile

TYPES = '[Content_Types].xml'
SIGNATURE = 'AppxSignature.p7x'
CATALOG = 'AppxMetadata/CodeIntegrity.cat'
SIGNING_TYPES = {
    SIGNATURE: 'application/vnd.ms-appx.signature',
    CATALOG: 'application/vnd.ms-pkiseccat',
}
NS = '{http://schemas.openxmlformats.org/package/2006/content-types}'

def require(valid):
    if not valid:
        raise ValueError('MSIX does not match the tested Ciao package')

def read_part(package, name):
    require(0 < package.getinfo(name).file_size < 8 * 1024 * 1024)
    return package.read(name)

def content_types(package, added):
    root = ET.fromstring(read_part(package, TYPES))
    require(root.tag == NS + 'Types' and not root.attrib)
    remaining = set(added)
    entries = []
    for row in root:
        require(not len(row))
        part = row.get('PartName', '').removeprefix('/')
        if part in added:
            require(part in remaining and row.tag == NS + 'Override')
            require(row.attrib == {'PartName': '/' + part, 'ContentType': SIGNING_TYPES[part]})
            remaining.remove(part)
        else:
            entries.append((row.tag, sorted(row.attrib.items())))
    require(not remaining)
    return sorted(entries)

def compare_contents(original, signed, publisher, version, exe_hash):
    with ZipFile(original) as a, ZipFile(signed) as b:
        before, after = set(a.namelist()), set(b.namelist())
        require(len(before) == len(a.namelist()) and len(after) == len(b.namelist()))
        require(before <= after and SIGNATURE not in before)
        added = after - before
        require(added == {SIGNATURE} or added == {SIGNATURE, CATALOG})
        identity = ET.fromstring(read_part(a, 'AppxManifest.xml')).find('{*}Identity')
        require(identity is not None and identity.get('Name') == 'ShareS.CiaoKiosk')
        require(identity.get('Publisher') == publisher and identity.get('Version') == version)
        require(identity.get('ProcessorArchitecture') == 'x64')
        require(sha256(read_part(a, 'Ciao.exe')).hexdigest() == exe_hash)
        require(content_types(a, set()) == content_types(b, added))
        for name in before - {TYPES}:
            require(read_part(a, name) == read_part(b, name))
