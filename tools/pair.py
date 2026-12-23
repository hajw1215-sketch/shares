"""Issue local TLS and release identities for one shares-kiosk pair."""

import argparse
import ipaddress
import os
from pathlib import Path
import re
import shutil
import subprocess
from datetime import datetime, timedelta, timezone

from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec, rsa
from cryptography.x509.oid import ExtendedKeyUsageOID, NameOID


CHECKOUT = Path(__file__).resolve().parents[1]
FIELD_RUNTIME = ("docs/quality.js", "shared/tray.mjs", "field/main.mjs", "field/screen.mjs", "field/share.js", "field/share.html", "shared/screen.mjs", "field/programs.mjs", "field/restart.mjs", "field/uptime.mjs", "field/diagnostics.mjs", "field/agent.mjs", "field/kiosk.mjs", "field/metrics.mjs", "field/state.mjs",
                 "shared/network.mjs", "shared/protocol.mjs", "shared/app.mjs")


def private_address(value):
    if is_overlay(value):
        return ipaddress.IPv4Address(value)
    return lan_address(value)


def is_overlay(value):
    try:
        return ipaddress.IPv4Address(value) in ipaddress.ip_network("100.64.0.0/10")
    except ipaddress.AddressValueError:
        return False


def lan_address(value):
    try:
        address = ipaddress.IPv4Address(value)
    except ipaddress.AddressValueError:
        raise argparse.ArgumentTypeError("Choose a valid IPv4 address.") from None
    first, second = address.packed[:2]
    if not (first in (10, 127) or (first == 172 and 16 <= second <= 31)
            or (first, second) in ((192, 168), (169, 254))):
        raise argparse.ArgumentTypeError("Choose a LAN, link-local or loopback address.")
    return address


def safe_output(value):
    path = Path(value)
    if (not path.is_absolute() or ".." in path.parts
            or not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_-]{0,79}", path.name)
            or path.is_reserved()):
        raise ValueError("Choose an absolute path with a simple folder name.")
    parent = path.parent.resolve(strict=True)
    if parent != path.parent:
        raise ValueError("Choose a path without symbolic links or junctions.")
    path = parent / path.name
    if path.is_relative_to(CHECKOUT) or not parent.is_dir():
        raise ValueError("Choose an existing parent outside the checkout.")
    if os.name == "nt":
        for directory in (parent, *parent.parents):
            if directory.lstat().st_file_attributes & 0x400:  # FILE_ATTRIBUTE_REPARSE_POINT
                raise ValueError("Choose a path without Windows reparse points.")
        return path, windows_identity(parent)
    if parent.stat().st_uid != os.getuid():
        raise ValueError("Choose a parent directory you own.")
    for directory in (parent, *parent.parents):
        info = directory.stat()
        sticky_ancestor = (
            directory != parent and info.st_uid in (0, os.getuid()) and info.st_mode & 0o1000
        )
        if info.st_uid not in (0, os.getuid()) or (info.st_mode & 0o022 and not sticky_ancestor):
            raise ValueError("Choose a path which other users cannot replace or write to.")
    return path, None


def windows_identity(parent):
    # Ignore inherit-only rules because they do not apply to the directory being checked.
    # On ancestors, allowing others to create siblings poses no risk to a protected child.
    script = """
$ErrorActionPreference = 'Stop'
$current = [System.Security.Principal.WindowsIdentity]::GetCurrent().User.Value
$trusted = @($current, 'S-1-5-18', 'S-1-5-32-544',
    'S-1-5-80-956008885-3418522649-1831038044-1853292631-2271478464')
$dir = [System.IO.DirectoryInfo]::new($env:SHARES_PAIR_PARENT)
$direct = $true
while ($null -ne $dir) {
    $acl = [System.IO.Directory]::GetAccessControl($dir.FullName)
    $raw = [System.Security.AccessControl.RawSecurityDescriptor]::new(
        $acl.GetSecurityDescriptorBinaryForm(), 0)
    if ($null -eq $raw.DiscretionaryAcl) { exit 1 }
    $owner = $acl.GetOwner([System.Security.Principal.SecurityIdentifier]).Value
    if ($owner -notin $trusted) { exit 1 }
    $mask = [int][System.Security.AccessControl.FileSystemRights](
        'DeleteSubdirectoriesAndFiles, Delete, ChangePermissions, TakeOwnership, WriteAttributes')
    if ($direct) { $mask = $mask -bor [int][System.Security.AccessControl.FileSystemRights]::Write }
    foreach ($rule in $acl.GetAccessRules($true, $true, [System.Security.Principal.SecurityIdentifier])) {
        if ($rule.AccessControlType -eq 'Allow' -and $rule.IdentityReference.Value -notin $trusted -and
            -not ($rule.PropagationFlags -band [System.Security.AccessControl.PropagationFlags]::InheritOnly) -and
            ([int]$rule.FileSystemRights -band ($mask -bor 0x50000000))) { exit 1 }
    }
    $dir = $dir.Parent
    $direct = $false
}
[Console]::WriteLine($current)
"""
    powershell = Path(os.environ["SystemRoot"]) / "System32/WindowsPowerShell/v1.0/powershell.exe"
    result = subprocess.run(
        [str(powershell), "-NoProfile", "-NonInteractive", "-Command", script],
        env={**os.environ, "SHARES_PAIR_PARENT": str(parent)},
        capture_output=True,
        creationflags=subprocess.CREATE_NO_WINDOW,
        timeout=10,
    )
    sid = result.stdout.strip()
    if result.returncode != 0 or not re.fullmatch(rb"S-1-(?:\d+-)*\d+", sid):
        raise ValueError("Choose a Windows parent directory protected from other users' writes.")
    return sid.decode("ascii")


def make_private_directory(path, sid):
    if sid is None:
        path.mkdir(mode=0o700)
        return
    import ctypes
    from ctypes import wintypes

    class SecurityAttributes(ctypes.Structure):
        _fields_ = [
            ("length", wintypes.DWORD),
            ("descriptor", wintypes.LPVOID),
            ("inherit_handle", wintypes.BOOL),
        ]

    kernel = ctypes.WinDLL("kernel32", use_last_error=True)
    convert = ctypes.WinDLL("advapi32", use_last_error=True)
    convert = convert.ConvertStringSecurityDescriptorToSecurityDescriptorW
    convert.argtypes = [wintypes.LPCWSTR, wintypes.DWORD, ctypes.POINTER(wintypes.LPVOID),
                        ctypes.POINTER(wintypes.DWORD)]
    kernel.CreateDirectoryW.argtypes = [wintypes.LPCWSTR, ctypes.POINTER(SecurityAttributes)]
    kernel.LocalFree.argtypes = [wintypes.LPVOID]
    kernel.LocalFree.restype = wintypes.LPVOID
    descriptor = wintypes.LPVOID()
    if not convert(f"O:{sid}D:P(A;OICI;FA;;;{sid})", 1, ctypes.byref(descriptor), None):
        raise ctypes.WinError(ctypes.get_last_error())
    try:
        attributes = SecurityAttributes(ctypes.sizeof(SecurityAttributes), descriptor, False)
        if not kernel.CreateDirectoryW(str(path), ctypes.byref(attributes)):
            raise ctypes.WinError(ctypes.get_last_error())
    finally:
        kernel.LocalFree(descriptor)


def name(label):
    return x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, label)])


def certificate(subject, issuer, key, now, lifetime):
    return (x509.CertificateBuilder().subject_name(subject).issuer_name(issuer)
            .public_key(key.public_key()).serial_number(x509.random_serial_number())
            .not_valid_before(now - timedelta(minutes=5)).not_valid_after(now + lifetime))


def key_usage(ca=False):
    return x509.KeyUsage(
        digital_signature=not ca, content_commitment=False, key_encipherment=False,
        data_encipherment=False, key_agreement=False, key_cert_sign=ca, crl_sign=ca,
        encipher_only=False, decipher_only=False,
    )


def private_pem(key):
    return key.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8,
                             serialization.NoEncryption())


def env_file(**settings):
    return "".join(f"{name}={value}\n" for name, value in settings.items()).encode("ascii")


def identities(address, port, center=None):
    now = datetime.now(timezone.utc)
    ca_key = ec.generate_private_key(ec.SECP256R1())
    ca_name = name("Shares Pair CA")
    ca = (certificate(ca_name, ca_name, ca_key, now, timedelta(days=91))
          .add_extension(x509.BasicConstraints(ca=True, path_length=0), critical=True)
          .add_extension(key_usage(ca=True), critical=True)
          .sign(ca_key, hashes.SHA256()))
    ca_pem = ca.public_bytes(serialization.Encoding.PEM)
    roles = {}
    for role, purpose in (("developer", ExtendedKeyUsageOID.CLIENT_AUTH),
                          ("field", ExtendedKeyUsageOID.SERVER_AUTH)):
        key = ec.generate_private_key(ec.SECP256R1())
        leaf = (certificate(name(f"Shares {role}"), ca_name, key, now, timedelta(days=90))
                .add_extension(x509.BasicConstraints(ca=False, path_length=None), critical=True)
                .add_extension(key_usage(), critical=True)
                .add_extension(x509.ExtendedKeyUsage([purpose]), critical=True))
        if role == "field":
            leaf = leaf.add_extension(x509.SubjectAlternativeName([x509.IPAddress(address)]),
                                      critical=False)
        signed = leaf.sign(ca_key, hashes.SHA256())
        if role == "field":
            field_fingerprint = signed.fingerprint(hashes.SHA256()).hex()
        else:
            manager_fingerprint = signed.fingerprint(hashes.SHA256()).hex()
        roles[role] = {
            "ca.pem": ca_pem,
            "tls-cert.pem": signed.public_bytes(serialization.Encoding.PEM),
            "tls-key.pem": private_pem(key),
        }
    release = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    common = dict(SHARES_PORT=port, SHARES_CA_FILE="ca.pem",
                  SHARES_CERT_FILE="tls-cert.pem", SHARES_KEY_FILE="tls-key.pem")
    roles["developer"]["release-sign.pem"] = private_pem(release)
    roles["developer"]["developer.env"] = env_file(
        **common, **({"SHARES_CENTER_ADDRESS": center} if center else {}), SHARES_PEER=address, SHARES_RELEASE_SIGN_FILE="release-sign.pem",
        SHARES_DEVICE_FINGERPRINT=field_fingerprint,
    )
    roles["field"]["release-verify.pem"] = release.public_key().public_bytes(
        serialization.Encoding.PEM, serialization.PublicFormat.SubjectPublicKeyInfo
    )
    roles["field"]["field.env"] = env_file(
        **common, **({"SHARES_CENTER_ADDRESS": center, "SHARES_CENTER_FINGERPRINT": manager_fingerprint}
                     if center else {}), SHARES_BIND_ADDRESS=address, SHARES_RELEASE_VERIFY_FILE="release-verify.pem",
    )
    roles["field"]["start-field.cmd"] = (
        b'@echo off\r\ncd /d "%~dp0" || exit /b 1\r\n'
        b'node --env-file=field.env app/field/main.mjs --lan\r\nif errorlevel 1 pause\r\n'
    )
    if center:
        roles["field"]["start-field.cmd"] = roles["field"]["start-field.cmd"].replace(b"--lan", b"--external")
    for source in FIELD_RUNTIME:
        roles["field"][f"app/{source}"] = (CHECKOUT / source).read_bytes()
    return roles


def write_pair(path, sid, roles):
    make_private_directory(path, sid)
    try:
        for role, files in roles.items():
            directory = path / role
            directory.mkdir(mode=0o700)
            for filename, contents in files.items():
                target = directory / filename
                target.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
                with open(
                    target, "xb",
                    opener=lambda target, flags: os.open(target, flags, 0o600),
                ) as handle:
                    handle.write(contents)
    except BaseException:
        shutil.rmtree(path)
        raise


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--vpn-center", type=private_address, help="management PC VPN IPv4")
    parser.add_argument("--address", type=private_address, required=True, help="field device IPv4")
    parser.add_argument("--port", type=int, default=8443, help="TCP port (default 8443)")
    parser.add_argument("--out", required=True, help="new absolute output folder outside checkout")
    args = parser.parse_args()
    if is_overlay(args.address) and not args.vpn_center:
        parser.error("Overlay addresses require --vpn-center.")
    if args.vpn_center and args.vpn_center.is_loopback != args.address.is_loopback:
        parser.error("Loopback testing requires two loopback addresses.")
    if not 1 <= args.port <= 65535:
        parser.error("Choose a port from 1 to 65535.")
    try:
        path, sid = safe_output(args.out)
        if os.path.lexists(path):
            raise FileExistsError
        write_pair(path, sid, identities(args.address, args.port, args.vpn_center))
    except FileExistsError:
        parser.error("The output folder already exists. Choose a fresh folder.")
    except ValueError as error:
        parser.error(str(error))
    except (OSError, subprocess.SubprocessError):
        parser.error("Could not create the private pairing folder. Check the output path and permissions.")
    print("Pair created. Keep developer/ on the development PC. Transfer only field/.")


if __name__ == "__main__":
    main()
