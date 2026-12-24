"""Negative TLS fixture. No persistent keys, trust-store edits or external requests."""
from datetime import datetime, timedelta, timezone
from http.server import BaseHTTPRequestHandler, HTTPServer
import os
from pathlib import Path
import ssl
import subprocess
import tempfile
import threading

from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import rsa

HERE = Path(__file__).resolve().parent
CSC = Path(os.environ['WINDIR']) / 'Microsoft.NET/Framework64/v4.0.30319/csc.exe'

class RejectServer(HTTPServer):
    def handle_error(self, request, client_address):
        # Windows may explicitly close the socket with a TLS alert.
        pass

class NeverReached(BaseHTTPRequestHandler):
    def handle(self):
        self.server.received_http |= bool(self.rfile.readline(256))

with tempfile.TemporaryDirectory(prefix='shares-negative-') as folder:
    root = Path(folder)
    now = datetime.now(timezone.utc)
    key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    name = x509.Name([x509.NameAttribute(x509.NameOID.COMMON_NAME, 'wrong.invalid')])
    cert = (x509.CertificateBuilder().issuer_name(name).subject_name(name)
            .not_valid_before(now - timedelta(hours=1)).not_valid_after(now + timedelta(hours=1))
            .public_key(key.public_key()).serial_number(x509.random_serial_number())
            .add_extension(x509.SubjectAlternativeName([x509.DNSName('wrong.invalid')]), critical=False)
            .sign(key, hashes.SHA256()))
    pem = root / 'fixture.pem'
    pem.write_bytes(cert.public_bytes(serialization.Encoding.PEM) +
                    key.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8,
                                      serialization.NoEncryption()))
    src = root / 'Probe.cs'
    src.write_text("""
using System;
using System.Net;
using System.Threading;
class Probe {
    static int Main(string[] args) {
        ServicePointManager.SecurityProtocol = SecurityProtocolType.SystemDefault;
        using(var api = new InboxClient(args[0])){
            try {
                api.Post(new {action="new"},null,CancellationToken.None).GetAwaiter().GetResult();
                return 1;
            }catch(Exception ex){
                if(!InboxTls.Rejected(ex))return 2;
                string why=InboxTls.Diagnose(args[0]);
                Console.WriteLine("Rejected: "+why);
                return why.Contains("UntrustedRoot") && why.Contains("NameMismatch") ? 0 : 3;
            }
        }
    }
}
""", encoding='utf8')
    exe = root / 'probe.exe'
    subprocess.run([str(CSC), '/nologo', '/platform:x64', '/codepage:65001',
                    '/reference:System.Net.Http.dll', '/reference:System.Web.Extensions.dll',
                    '/reference:System.Security.dll', '/out:'+str(exe), str(HERE/'InboxClient.cs'), str(src)], check=True)
    with RejectServer(('127.0.0.1', 0), NeverReached) as server:
        server.received_http = False
        tls = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        tls.load_cert_chain(pem)
        server.socket = tls.wrap_socket(server.socket, server_side=True)
        threading.Thread(target=server.serve_forever, daemon=True).start()
        try:
            subprocess.run([str(exe), 'https://127.0.0.1:'+str(server.server_port)], check=True, timeout=35)
        finally:
            server.shutdown()
        if server.received_http:
            raise AssertionError('HTTP sent to untrusted server')
        print('PASS: no HTTP request sent to untrusted server')
