$ErrorActionPreference = 'Stop'
$root = Join-Path ([IO.Path]::GetTempPath()) ('zelowy-ci-' + [guid]::NewGuid().ToString('N'))
$source = Join-Path $PSScriptRoot '..\scripts\windows-backup'
foreach ($file in (Get-ChildItem -LiteralPath $source -Filter '*.ps1')) {
    $tokens = $null
    $errors = $null
    [System.Management.Automation.Language.Parser]::ParseFile($file.FullName, [ref]$tokens, [ref]$errors) | Out-Null
    if ($errors.Count -gt 0) { throw ($file.Name + ': ' + ($errors | Out-String)) }
}
try {
    New-Item -ItemType Directory -Path $root | Out-Null
    $scripts = Join-Path $root 'scripts'
    $destination = Join-Path $root 'copies'
    New-Item -ItemType Directory -Path $scripts, $destination | Out-Null
    Copy-Item (Join-Path $source '*') $scripts
    $mock = Join-Path $root 'cli-mock.ps1'
    @'
if ($args -contains '--help') { Write-Output '--db-url --role-only --data-only --use-copy'; exit 0 }
if (Test-Path (Join-Path $PSScriptRoot 'fail')) { exit 1 }
$index = [array]::IndexOf($args, '--file')
if ($index -lt 0) { exit 1 }
Set-Content -LiteralPath $args[$index+1] -Value '-- SQL de teste, sem dados reais'
exit 0
'@ | Set-Content $mock
    $cli = Join-Path $root 'cli-mock.cmd'
    '@powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0cli-mock.ps1" %*' | Set-Content $cli
    $docker = Join-Path $root 'docker-mock.cmd'
    '@exit /b 0' | Set-Content $docker
    $secure = ConvertTo-SecureString 'senha de teste suficientemente longa' -AsPlainText -Force
    $secure | ConvertFrom-SecureString | Set-Content (Join-Path $root 'database.dpapi')
    $secure | ConvertFrom-SecureString | Set-Content (Join-Path $root 'encryption.dpapi')
    @{ DatabaseUrl = 'postgresql://user@example.invalid:5432/postgres'; Destination = $destination; Node = (Get-Command node.exe).Source; Cli = $cli; Docker = $docker } |
        ConvertTo-Json | Set-Content (Join-Path $root 'config.json')
    for ($i=0; $i -lt 14; $i++) { Set-Content (Join-Path $destination ('zelowy-admin-20000101T000000' + $i.ToString('00') + 'Z.zmb')) 'copia antiga simulada' }
    $runner = Join-Path $scripts 'Run-Backup.ps1'
    # Somente na copia de teste, mostra a excecao para diagnostico; nao ha dados reais.
    $runnerText = Get-Content $runner -Raw
    $runnerText = $runnerText.Replace('# Nao grava mensagens de ferramentas:', 'Write-Host ($_ | Out-String); # Nao grava mensagens de ferramentas:')
    Set-Content $runner $runnerText
    & powershell.exe -NoProfile -ExecutionPolicy Bypass -File $runner -Root $root
    if ($LASTEXITCODE -ne 0) { throw 'Execucao simulada falhou' }
    $status = Get-Content (Join-Path $root 'status.json') -Raw | ConvertFrom-Json
    if (-not $status.success) { throw 'Status de sucesso ausente' }
    if (@(Get-ChildItem $destination -Filter '*.zmb').Count -ne 14) { throw 'Retencao incorreta' }
    Set-Content (Join-Path $root 'fail') 'simular falha'
    $before = @(Get-ChildItem $destination -Filter '*.zmb').Name -join ','
    & powershell.exe -NoProfile -ExecutionPolicy Bypass -File $runner -Root $root
    if ($LASTEXITCODE -eq 0) { throw 'Falha da exportacao foi ignorada' }
    $after = @(Get-ChildItem $destination -Filter '*.zmb').Name -join ','
    if ($before -ne $after) { throw 'Retencao executada apos falha' }
    if (@(Get-ChildItem $root -Filter 'work-*').Count -ne 0) { throw 'Temporarios nao foram removidos' }
    Write-Host 'OK: sintaxe PowerShell, DPAPI, pacote, criptografia, retencao e falha sem apagar copias.'
} finally {
    Remove-Item -LiteralPath $root -Recurse -Force -ErrorAction SilentlyContinue
}

# O codigo 1 da falha simulada foi esperado e verificado acima.
exit 0
