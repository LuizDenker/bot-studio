<#
.SYNOPSIS
    Sobe a stack local do Bothub: Redis, Postgres, API, worker, web e CDP.

.DESCRIPTION
    Idempotente: serviços já ativos nas portas esperadas são ignorados.
    O caminho do Redis pode ser informado com -RedisExe (detectado automaticamente
    no diretório temporário do OpenCode quando omitido).

.EXAMPLE
    .\scripts\dev-up.ps1

.EXAMPLE
    .\scripts\dev-up.ps1 -RedisExe 'C:\redis\redis-server.exe' -SkipCdp
#>
[CmdletBinding()]
param(
  [string] $RedisExe,
  [string] $PgCtl = 'C:\Users\Public\bothub-pg\bin\pg_ctl.exe',
  [string] $PgData = 'C:\Users\Public\bothub-pgdata',
  [string] $PgLog = 'C:\Users\Public\bothub-pg.log',
  [string] $EdgeExe = 'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe',
  [string] $ChromeProfile = 'C:\Users\Public\bothub-cdp',
  [switch] $SkipCdp
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Set-Location -LiteralPath $root
$env:DOTENV_CONFIG_PATH = Join-Path $root '.env'

function Test-Port {
  param([int] $Port)
  return [bool] (Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1)
}

function Wait-Port {
  param([int] $Port, [string] $Name, [int] $TimeoutSec = 60)
  $deadline = (Get-Date).AddSeconds($TimeoutSec)
  while ((Get-Date) -lt $deadline) {
    if (Test-Port $Port) {
      Write-Host "  ok  $Name (:$Port)"
      return $true
    }
    Start-Sleep -Milliseconds 500
  }
  Write-Warning "  falha  $Name não abriu a porta $Port em ${TimeoutSec}s"
  return $false
}

function Wait-Http {
  param([string] $Url, [string] $Name, [int] $TimeoutSec = 60)
  $deadline = (Get-Date).AddSeconds($TimeoutSec)
  while ((Get-Date) -lt $deadline) {
    $code = curl.exe -s -o NUL -w '%{http_code}' --max-time 5 $Url
    if ($code -match '^[23]\d\d$') {
      Write-Host "  ok  $Name (HTTP $code)"
      return $true
    }
    Start-Sleep -Seconds 1
  }
  Write-Warning "  falha  $Name não respondeu em ${TimeoutSec}s"
  return $false
}

function Wait-ProcessCommand {
  param([string] $Pattern, [string] $Name, [int] $TimeoutSec = 30)
  $deadline = (Get-Date).AddSeconds($TimeoutSec)
  while ((Get-Date) -lt $deadline) {
    $found = Get-CimInstance Win32_Process -Filter "Name = 'node.exe'" |
      Where-Object { $_.CommandLine -like "*$Pattern*" } | Select-Object -First 1
    if ($found) {
      Write-Host "  ok  $Name (pid $($found.ProcessId))"
      return $true
    }
    Start-Sleep -Milliseconds 500
  }
  Write-Warning "  falha  $Name não iniciou em ${TimeoutSec}s"
  return $false
}

$status = [ordered]@{}

Write-Host '== Redis =='
if (-not $RedisExe) {
  $default = Join-Path $env:TEMP 'opencode\bothub-redis8\Redis-8.10.3-Windows-x64-msys2\redis-server.exe'
  if (Test-Path -LiteralPath $default) {
    $RedisExe = $default
  }
  else {
    $found = Get-ChildItem -LiteralPath (Join-Path $env:TEMP 'opencode') -Recurse -Depth 5 -Filter 'redis-server.exe' -ErrorAction SilentlyContinue |
      Select-Object -First 1
    if ($found) { $RedisExe = $found.FullName }
  }
}
if (-not $RedisExe -or -not (Test-Path -LiteralPath $RedisExe)) {
  throw 'Redis não encontrado. Informe o caminho com -RedisExe.'
}
if (Test-Port 6379) {
  Write-Host '  já ativo'
}
else {
  $redisDir = Split-Path -Parent $RedisExe
  $redisArgs = "--port 6379 --bind 127.0.0.1 --save 60 1 --dir `"$redisDir`""
  Start-Process -FilePath $RedisExe -ArgumentList $redisArgs -WindowStyle Hidden
}
$status.Redis = Wait-Port 6379 'Redis' 30

Write-Host '== Postgres =='
if (Test-Port 5432) {
  Write-Host '  já ativo'
}
else {
  if (-not (Test-Path -LiteralPath $PgCtl)) { throw "pg_ctl não encontrado: $PgCtl" }
  $pgBin = Split-Path -Parent $PgCtl
  $pgInstall = Split-Path -Parent $pgBin
  $env:PATH = "$(Join-Path $pgInstall 'lib');$pgBin;$env:PATH"
  $pgArgs = "-D `"$PgData`" -l `"$PgLog`" -o `"-p 5432 -h 127.0.0.1`" start"
  # Sem -Wait: no Windows ele tambem espera os processos filhos (postgres), travando o script.
  Start-Process -FilePath $PgCtl -ArgumentList $pgArgs -WindowStyle Hidden
}
$status.Postgres = Wait-Port 5432 'Postgres' 60

$corepack = (Get-Command corepack -ErrorAction Stop).Source

Write-Host '== API =='
if (Test-Port 3001) {
  Write-Host '  já ativo'
}
else {
  Start-Process -FilePath $corepack -ArgumentList @('pnpm', '--filter', '@bothub/api', 'dev') -WindowStyle Hidden
}
$status.Api = Wait-Port 3001 'API' 90
$status.ApiHealth = Wait-Http 'http://127.0.0.1:3001/health' 'API health' 30

Write-Host '== Worker =='
if (Wait-ProcessCommand 'src/worker.ts' 'worker já ativo' 1) {
  $status.Worker = $true
}
else {
  Start-Process -FilePath $corepack -ArgumentList @('pnpm', '--filter', '@bothub/api', 'worker') -WindowStyle Hidden
  $status.Worker = Wait-ProcessCommand 'src/worker.ts' 'worker' 30
}

Write-Host '== Web =='
if (Test-Port 3000) {
  Write-Host '  já ativo'
}
else {
  Start-Process -FilePath $corepack -ArgumentList @('pnpm', '--filter', 'web', 'dev') -WindowStyle Hidden
}
$status.Web = Wait-Port 3000 'Web' 90
$status.WebHome = Wait-Http 'http://localhost:3000/' 'Web home' 150

if (-not $SkipCdp) {
  Write-Host '== CDP =='
  if (Test-Port 9222) {
    Write-Host '  já ativo'
  }
  elseif (-not (Test-Path -LiteralPath $EdgeExe)) {
    Write-Warning "  Edge não encontrado: $EdgeExe"
    $status.Cdp = $false
  }
  else {
    $cdpArgs = @(
      '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
      '--remote-debugging-port=9222', "--user-data-dir=$ChromeProfile", 'about:blank'
    )
    Start-Process -FilePath $EdgeExe -ArgumentList $cdpArgs -WindowStyle Hidden
  }
  $status.Cdp = Wait-Port 9222 'CDP' 30
}

Write-Host ''
Write-Host ('{0,-14} {1}' -f 'SERVIÇO', 'STATUS')
Write-Host ('{0,-14} {1}' -f '--------------', '------')
foreach ($key in $status.Keys) {
  $label = if ($status[$key]) { 'ok' } else { 'FALHOU' }
  Write-Host ('{0,-14} {1}' -f $key, $label)
}

if ($status.Values -contains $false) { exit 1 }
