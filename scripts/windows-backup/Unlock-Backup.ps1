param([Parameter(Mandatory = $true)][string]$File, [Parameter(Mandatory = $true)][string]$OutputZip)
$ErrorActionPreference = 'Stop'
$password = Read-Host 'Senha usada para proteger este backup administrativo' -AsSecureString
try {
    $env:ZELOWY_BACKUP_PASSWORD = (New-Object System.Net.NetworkCredential('', $password)).Password
    & node.exe (Join-Path $PSScriptRoot 'crypto.mjs') decrypt $File $OutputZip
    if ($LASTEXITCODE -ne 0) { throw 'Nao foi possivel abrir o arquivo. Confira senha e integridade.' }
    Write-Host 'ZIP decifrado. Contem dados sensiveis: abra apenas em pasta privada.'
    Write-Host 'Nao execute os SQL em producao. Siga o guia e teste em ambiente isolado.'
} finally { Remove-Item Env:ZELOWY_BACKUP_PASSWORD -ErrorAction SilentlyContinue }
