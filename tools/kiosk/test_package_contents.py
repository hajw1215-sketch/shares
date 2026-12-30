"""Content policy tests with synthetic ZIP parts. No signature or installer is created."""
from io import BytesIO
from hashlib import sha256
import unittest
from zipfile import ZipFile
from package_contents import compare_contents, SIGNATURE, CATALOG, SIGNING_TYPES, TYPES

def sample(signed=False, catalog=False, changes=None):
    payload = {'AppxManifest.xml': b'<Package><Identity Name="ShareS.CiaoKiosk" Publisher="CN=Test" Version="2.6.2.0" ProcessorArchitecture="x64"/></Package>',
               'Ciao.exe': b'test fixture', 'www/index.html': b'local'}
    declarations = ''
    for name in ([SIGNATURE] if signed else []) + ([CATALOG] if catalog else []):
        payload[name] = b'placeholder'
        declarations += f'<Override PartName="/{name}" ContentType="{SIGNING_TYPES[name]}"/>'
    payload[TYPES] = ('<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
                      declarations + '</Types>').encode()
    payload.update(changes or {})
    output = BytesIO()
    with ZipFile(output, 'w') as z:
        for name, data in payload.items():
            z.writestr(name, data)
    return output

class SigningLayout(unittest.TestCase):
    def compare(self, candidate, publisher='CN=Test', exe=b'test fixture'):
        compare_contents(sample(), candidate, publisher, '2.6.2.0', sha256(exe).hexdigest())

    def test_known_layouts(self):
        for catalog in (True, False):
            self.compare(sample(True, catalog))

    def test_unexpected_payload(self):
        for changes in ({'www/index.html': b'changed'}, {'extra': b'new'}, {'Ciao.exe': b'replaced'},
                        {TYPES: b'<Types/>'}, {'AppxManifest.xml': b'other'}):
            with self.subTest(parts=list(changes)), self.assertRaises(ValueError):
                self.compare(sample(True, True, changes))

    def test_wrong_baseline(self):
        with self.assertRaises(ValueError):
            self.compare(sample())
        with self.assertRaises(ValueError):
            self.compare(sample(True), publisher='CN=Other')
        with self.assertRaises(ValueError):
            self.compare(sample(True), exe=b'other')

if __name__ == '__main__':
    unittest.main()
