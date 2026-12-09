param([string]$Root = (Join-Path $env:LOCALAPPDATA 'ZelowyMoneyBackup'))
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
$work = $null
$locked = $false
$stage = 'inicializacao'
$mutex = New-Object System.Threading.Mutex($false, 'Local\ZelowyMoneyAdminBackup')
function Write-Status([bool]$Success, [string]$Message) {
    $record = @{ timestamp = (Get-Date).ToUniversalTime().ToString('o'); success = $Success; message = $Message }
    $record | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $Root 'status.json') -Encoding UTF8
    Add-Content -LiteralPath (Join-Path $Root 'history.log') -Value ("{0} {1} {2}" -f $record.timestamp, $Success, $Message)
}
function Read-Secret([string]$Name) {
    $secure = (Get-Content -LiteralPath (Join-Path $Root $Name) -Raw).Trim() | ConvertTo-SecureString
    return (New-Object System.Net.NetworkCredential('', $secure)).Password
}
try {
    $locked = $mutex.WaitOne(0)
    if (-not $locked) { exit 0 }
    $config = Get-Content -LiteralPath (Join-Path $Root 'config.json') -Raw | ConvertFrom-Json
    $work = Join-Path $Root ('work-' + [guid]::NewGuid().ToString('N'))
    New-Item -ItemType Directory -Path $work | Out-Null
    # Pastas herdam ACL privada definida na instalacao.
    $env:SUPABASE_DB_PASSWORD = Read-Secret 'database.dpapi'
    $stage = 'docker'
    & $config.Docker info *> $null
    if ($LASTEXITCODE -ne 0) { throw 'Docker indisponivel' }
    $stage = 'cli-help'
    $help = & $config.Cli db dump --help 2>&1 | Out-String
    if ($LASTEXITCODE -ne 0 -or $help -notmatch '--db-url' -or $help -notmatch '--role-only' -or $help -notmatch '--data-only') { throw 'CLI incompativel' }
    $jobs = @(
        @{ Name = 'roles.sql'; Args = @('--role-only') },
        @{ Name = 'schema.sql'; Args = @() },
        @{ Name = 'data.sql'; Args = @('--data-only', '--use-copy', '-x', 'storage.buckets_vectors', '-x', 'storage.vector_indexes') }
    )
    Push-Location $work
    try {
        foreach ($job in $jobs) {
            $stage = 'dump-' + $job.Name
            $target = Join-Path $work $job.Name
            $dumpArgs = @('db', 'dump', '--db-url', $config.DatabaseUrl, '--file', $target) + $job.Args
            & $config.Cli @dumpArgs *> $null
            if ($LASTEXITCODE -ne 0 -or -not (Test-Path -LiteralPath $target) -or (Get-Item -LiteralPath $target).Length -eq 0) { throw 'Exportacao falhou' }
        }
    } finally { Pop-Location }
    Remove-Item Env:SUPABASE_DB_PASSWORD -ErrorAction SilentlyContinue
    $manifest = @{ format = 'zelowy-admin-bundle'; version = 1; project = 'rrannyontvtzrnpcjwrl'; created_at = (Get-Date).ToUniversalTime().ToString('o'); files = @() }
    foreach ($job in $jobs) {
        $file = Join-Path $work $job.Name
        $manifest.files += @{ name = $job.Name; sha256 = (Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash; bytes = (Get-Item -LiteralPath $file).Length }
    }
    $manifest | ConvertTo-Json -Depth 5 | Set-Content -LiteralPath (Join-Path $work 'manifest.json') -Encoding UTF8
    $archive = Join-Path $work 'database.zip'
    $stage = 'zip'
    Compress-Archive -LiteralPath @((Join-Path $work 'roles.sql'), (Join-Path $work 'schema.sql'), (Join-Path $work 'data.sql'), (Join-Path $work 'manifest.json')) -DestinationPath $archive
    $env:ZELOWY_BACKUP_PASSWORD = Read-Secret 'encryption.dpapi'
    $name = 'zelowy-admin-' + (Get-Date).ToUniversalTime().ToString('yyyyMMddTHHmmssfffZ') + '.zmb'
    $output = Join-Path $config.Destination $name
    $stage = 'criptografia'
    & $config.Node (Join-Path $PSScriptRoot 'crypto.mjs') encrypt $archive $output
    if ($LASTEXITCODE -ne 0) { throw 'Criptografia falhou' }
    # Criptografia so retorna sucesso depois de decifrar e conferir SHA-256.
    # Retencao aplicada apenas depois de uma nova copia valida.
    $stage = 'retencao'
    Get-ChildItem -LiteralPath $config.Destination -Filter 'zelowy-admin-*.zmb' -File |
        Sort-Object Name -Descending | Select-Object -Skip 14 | Remove-Item -Force
    Write-Status $true ("Copia validada: " + $name)
    Write-Host 'Backup concluido e arquivo criptografado verificado.'
} catch {
    # Nao grava mensagens de ferramentas: elas podem conter credenciais ou dados.
    try { Write-Status $false ('Backup falhou na etapa: ' + $stage + '. Confira requisitos e conexao.') } catch {}
    Write-Error 'Backup nao concluido. Consulte status.json e history.log na pasta ZelowyMoneyBackup em LOCALAPPDATA.' -ErrorAction Continue
    exit 1
} finally {
    Remove-Item Env:SUPABASE_DB_PASSWORD -ErrorAction SilentlyContinue
    Remove-Item Env:ZELOWY_BACKUP_PASSWORD -ErrorAction SilentlyContinue
    if ($work -and (Test-Path -LiteralPath $work)) { Remove-Item -LiteralPath $work -Recurse -Force }
    if ($locked) { $mutex.ReleaseMutex() }
    $mutex.Dispose()
}
