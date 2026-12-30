# Read-only guard for the optional host signer. Never install or export keys.
$ErrorActionPreference = 'Stop'
Import-Module (Join-Path $PSHOME 'Modules\Microsoft.PowerShell.Security\Microsoft.PowerShell.Security.psd1')
$thumbprint = $env:CIAO_SIGNER_THUMBPRINT
if ($thumbprint -notmatch '\A[0-9a-f]{40}\z') { throw 'Select one certificate from CurrentUser\My' }
$cert = Get-Item -LiteralPath "Cert:\CurrentUser\My\$thumbprint"
if (-not $cert.HasPrivateKey -or $cert.Subject -cne $env:CIAO_PUBLISHER) {
    throw 'Publisher or signing key mismatch'
}
if ($cert.Subject -eq $cert.Issuer) { throw 'Self-signed publishers are ineligible for automatic signing' }
if ($cert.EnhancedKeyUsageList.ObjectId -notcontains '1.3.6.1.5.5.7.3.3') {
    throw 'Code signing EKU required'
}
$chain = [System.Security.Cryptography.X509Certificates.X509Chain]::new()
try {
    $chain.ChainPolicy.RevocationMode = 'Online'
    $chain.ChainPolicy.UrlRetrievalTimeout = [TimeSpan]::FromSeconds(12)
    [void]$chain.ChainPolicy.ApplicationPolicy.Add([System.Security.Cryptography.Oid]::new('1.3.6.1.5.5.7.3.3'))
    if (-not $chain.Build($cert)) { throw 'Untrusted publisher or unavailable revocation status' }
} finally {
    $chain.Dispose()
}
$kits = Join-Path ([Environment]::GetFolderPath('ProgramFilesX86')) 'Windows Kits\10\bin'
$tool = Get-ChildItem -Path "$kits\10.*\x64\signtool.exe" -File |
    Sort-Object { [version]$_.Directory.Parent.Name } -Descending | Select-Object -First 1
if (-not $tool -or (Get-AuthenticodeSignature -LiteralPath $tool.FullName).Status -ne 'Valid') {
    throw 'Trusted Windows SDK SignTool required'
}
Write-Output $tool.FullName
