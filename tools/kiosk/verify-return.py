"""Only Windows-trusted, content-matched packages qualify for the feed."""
from pathlib import Path
import subprocess
import sys
from package_contents import compare_contents

original, signed = map(Path, sys.argv[1:3])
tool = next(Path('C:/Program Files (x86)/Windows Kits/10/bin').glob('10.*/x64/signtool.exe'))
if subprocess.run([str(tool), 'verify', '/pa', '/all', str(signed.resolve())]).returncode:
    sys.exit(31)
compare_contents(original, signed, *sys.argv[3:6])
print('Signed package matches tested content')
