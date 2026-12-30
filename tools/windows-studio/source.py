"""Package the reviewed source set only. Never walk a developer's workspace."""
import hashlib, sys, zipfile
from pathlib import Path
root = Path(__file__).resolve().parents[2]
out = Path(sys.argv[1])
names = ["LICENSE","projects/framemint/FrameMint.cs"]+["tools/windows-studio/"+n for n in
         ["Original.cs","LayoutRule.cs","Studio.cs","README.md","ShareS-Studio.csproj"]]
with zipfile.ZipFile(out,"x",zipfile.ZIP_DEFLATED) as z:
    for name in names:
        src = root/name
        if src.is_symlink() or not src.is_file():
            raise ValueError(name)
        data = src.read_text(encoding="utf8").encode("utf8")
        info = zipfile.ZipInfo(name)
        info.compress_type = zipfile.ZIP_DEFLATED
        z.writestr(info,data)
print(hashlib.sha256(out.read_bytes()).hexdigest())
