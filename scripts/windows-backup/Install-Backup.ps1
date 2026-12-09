param([ValidatePattern('^\d{2}:\d{2}$')][string]$Time = '18:00')
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
if ($env:OS -ne 'Windows_NT') { throw 'Execute no Windows.' }
$root = Join-Path $env:LOCALAPPDATA 'ZelowyMoneyBackup'
$destination = Join-Path $env:USERPROFILE 'ZelowyMoneyBackups'
$taskName = 'ZelowyMoney-BackupDiario'
if (Test-Path -LiteralPath $root) { throw 'Ja existe uma instalacao ou tentativa anterior em LOCALAPPDATA\ZelowyMoneyBackup. Preserve as credenciais e backups existentes antes de reconfigurar.' }
$hour = [datetime]::ParseExact($Time, 'HH:mm', [cultureinfo]::InvariantCulture)
$node = (Get-Command node.exe -ErrorAction Stop).Source
$cli = (Get-Command supabase.exe -ErrorAction Stop).Source
$docker = (Get-Command docker.exe -ErrorAction Stop).Source
& $node --version
if ($LASTEXITCODE -ne 0) { throw 'Node indisponivel.' }
& $docker info *> $null
if ($LASTEXITCODE -ne 0) { throw 'Abra o Docker Desktop e aguarde o motor iniciar.' }
$help = & $cli db dump --help 2>&1 | Out-String
if ($LASTEXITCODE -ne 0 -or $help -notmatch '--db-url' -or $help -notmatch '--role-only') { throw 'Confira a instalacao da CLI Supabase.' }
Write-Host 'No Supabase, abra Connect > Session pooler e copie a URI mantendo [YOUR-PASSWORD] como marcador.'
Write-Host 'Nao substitua a senha dentro da URI: ela sera solicitada separadamente e sem aparecer na tela.'
$uriText = Read-Host 'URI do banco com [YOUR-PASSWORD]'
$uri = [uri]$uriText
if ($uri.Scheme -notin @('postgres', 'postgresql') -or $uri.Host -notmatch '\.pooler\.supabase\.com$' -or $uri.Port -ne 5432) { throw 'Use Session pooler na porta 5432.' }
$user = $uri.UserInfo.Split(':')[0]
if ($user -ne 'postgres.rrannyontvtzrnpcjwrl' -or $uri.AbsolutePath -ne '/postgres') { throw 'A conexao nao pertence ao projeto esperado da Zelowy Money.' }
# Reconstrucao sem senha nem parametros inesperados.
$databaseUrl = 'postgresql://' + $user + '@' + $uri.Host + ':5432/postgres?sslmode=require'
$databasePassword = Read-Host 'Senha do BANCO Supabase (nao a senha de login no site)' -AsSecureString
$encryptionPassword = Read-Host 'Crie uma senha de backup forte, com pelo menos 16 caracteres' -AsSecureString
$confirm = Read-Host 'Confirme a senha do backup' -AsSecureString
$plain = (New-Object System.Net.NetworkCredential('', $encryptionPassword)).Password
$plainConfirm = (New-Object System.Net.NetworkCredential('', $confirm)).Password
if ($plain.Length -lt 16 -or $plain.Length -gt 1024 -or $plain -cne $plainConfirm) { throw 'As senhas precisam coincidir e ter de 16 a 1024 caracteres.' }
$plain = $null
$plainConfirm = $null
Write-Host 'Guarde a senha do backup em um gerenciador de senhas. Sem ela, nao podera abrir as copias em outro computador.'
function Set-PrivateFolder([string]$Path) {
    New-Item -ItemType Directory -Path $Path -Force | Out-Null
    $owner = [System.Security.Principal.WindowsIdentity]::GetCurrent().User
    $system = New-Object System.Security.Principal.SecurityIdentifier('S-1-5-18')
    $acl = New-Object System.Security.AccessControl.DirectorySecurity
    $acl.SetAccessRuleProtection($true, $false)
    $inherit = [System.Security.AccessControl.InheritanceFlags]'ContainerInherit,ObjectInherit'
    $propagate = [System.Security.AccessControl.PropagationFlags]::None
    $allow = [System.Security.AccessControl.AccessControlType]::Allow
    $rights = [System.Security.AccessControl.FileSystemRights]::FullControl
    $acl.AddAccessRule((New-Object System.Security.AccessControl.FileSystemAccessRule($owner, $rights, $inherit, $propagate, $allow)))
    $acl.AddAccessRule((New-Object System.Security.AccessControl.FileSystemAccessRule($system, $rights, $inherit, $propagate, $allow)))
    Set-Acl -LiteralPath $Path -AclObject $acl
}
Set-PrivateFolder $root
Set-PrivateFolder $destination
$scripts = Join-Path $root 'scripts'
New-Item -ItemType Directory -Path $scripts | Out-Null
foreach ($name in @('Run-Backup.ps1', 'Unlock-Backup.ps1', 'crypto.mjs')) {
    Copy-Item -LiteralPath (Join-Path $PSScriptRoot $name) -Destination (Join-Path $scripts $name)
}
$databasePassword | ConvertFrom-SecureString | Set-Content -LiteralPath (Join-Path $root 'database.dpapi') -Encoding ASCII
$encryptionPassword | ConvertFrom-SecureString | Set-Content -LiteralPath (Join-Path $root 'encryption.dpapi') -Encoding ASCII
@{ DatabaseUrl = $databaseUrl; Destination = $destination; Node = $node; Cli = $cli; Docker = $docker } |
    ConvertTo-Json | Set-Content -LiteralPath (Join-Path $root 'config.json') -Encoding UTF8
# Teste real de leitura + criptografia antes de criar o agendamento.
$powershell = Join-Path $PSHOME 'powershell.exe'
$runner = Join-Path $scripts 'Run-Backup.ps1'
& $powershell -NoProfile -ExecutionPolicy Bypass -File $runner -Root $root
if ($LASTEXITCODE -ne 0) { throw 'O primeiro backup falhou. A tarefa NAO foi instalada. Consulte o guia para reconfigurar a tentativa incompleta.' }
$identity = [System.Security.Principal.WindowsIdentity]::GetCurrent().Name
$action = New-ScheduledTaskAction -Execute $powershell -Argument ('-NoProfile -NonInteractive -ExecutionPolicy Bypass -File "' + $runner + '" -Root "' + $root + '"') -WorkingDirectory $scripts
$trigger = New-ScheduledTaskTrigger -Daily -At $hour
$principal = New-ScheduledTaskPrincipal -UserId $identity -LogonType Interactive -RunLevel Limited
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -RunOnlyIfNetworkAvailable -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Hours 2) -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 15)
Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigger -Principal $principal -Settings $settings | Out-Null
Write-Host ("Instalado: " + $taskName + ", diariamente as " + $Time + " no horario deste Windows.")
Write-Host ("Arquivos: " + $destination)
Write-Host ("Resultado: " + (Join-Path $root 'status.json'))
Write-Host 'Seu usuario precisa estar conectado. Mantenha Docker e internet disponiveis.'
Write-Host 'Copie periodicamente os arquivos .zmb para um destino privado externo.'
