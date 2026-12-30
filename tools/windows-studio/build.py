"""Build a local, offline Studio from verified project sources."""
import os, subprocess, sys, tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
CSC = Path(os.environ["WINDIR"])/"Microsoft.NET/Framework64/v4.0.30319/csc.exe"
dest = Path(sys.argv[1]).resolve()
if dest.exists() or dest.suffix.lower() != ".exe":
    raise ValueError("Choose a fresh .exe output path")
with tempfile.TemporaryDirectory(prefix="studio-build-") as tmp:
    d = Path(tmp)
    subprocess.run(["node", str(ROOT/"tools/windows-studio/generate.mjs"), tmp, *sys.argv[2:]],check=True)
    (d/"FrameMint.cs").write_bytes((ROOT/"projects/framemint/FrameMint.cs").read_bytes())
    exe = d/"ShareS-Studio.exe"
    subprocess.run([str(CSC),"/nologo","/platform:x64","/codepage:65001","/utf8output","/t:winexe","/optimize+","/out:"+str(exe),
        *["/resource:"+f+","+f for f in ["FrameMint.cs","Original.cs","LayoutRule.cs"]],str(ROOT/"tools/windows-studio/Studio.cs")],cwd=d,check=True)
    with dest.open("xb") as f:
        f.write(exe.read_bytes())
