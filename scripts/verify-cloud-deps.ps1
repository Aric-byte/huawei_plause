#Requires -Version 5.1
param(
    [string]$BaseUrl = 'http://127.0.0.1:3112',
    [switch]$NoStart,
    [switch]$SkipBuild
)

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$OutputEncoding = [System.Text.Encoding]::UTF8

$RepoRoot = Split-Path -Parent $PSScriptRoot
$serverProcess = $null

function Get-Health {
    try {
        $response = Invoke-RestMethod -Uri "$BaseUrl/health" -Method Get -TimeoutSec 3
        return $response
    }
    catch {
        return $null
    }
}

function Get-Capabilities {
    try {
        $response = Invoke-RestMethod -Uri "$BaseUrl/api/v1/capabilities" -Method Get -TimeoutSec 3
        if ($response.code -eq 0) {
            return $response.data
        }
    }
    catch {
        return $null
    }
    return $null
}

function Format-Status {
    param([bool]$Pass, [string]$Detail)
    if ($Pass) {
        return "PASS  $Detail"
    }
    return "BLOCKED  $Detail"
}

$uri = [Uri]$BaseUrl
if (-not $uri.IsAbsoluteUri) {
    throw "BaseUrl 必须是绝对 URL：$BaseUrl"
}

try {
    $health = Get-Health
    if ($null -eq $health) {
        if ($NoStart) {
            throw "服务不可达且指定了 -NoStart：$BaseUrl"
        }
        if ($uri.Host -notin @('127.0.0.1', 'localhost')) {
            throw "远程服务不可达，请先启动服务或使用 -NoStart 配合可达地址：$BaseUrl"
        }

        $serverEntry = Join-Path $RepoRoot 'server/dist/index.js'
        if (-not (Test-Path $serverEntry)) {
            if ($SkipBuild) {
                throw 'server/dist/index.js 不存在，且指定了 -SkipBuild。'
            }
            Write-Host 'Building server before cloud dependency verification...'
            Push-Location $RepoRoot
            try {
                & npm run build:server
                if ($LASTEXITCODE -ne 0) {
                    throw 'server 构建失败'
                }
            }
            finally {
                Pop-Location
            }
        }

        $port = if ($uri.Port -gt 0) { $uri.Port } else { 80 }
        $env:PORT = "$port"
        Write-Host "Starting single-port service on $BaseUrl ..."
        $node = (Get-Command node -ErrorAction Stop).Source
        $serverProcess = Start-Process -FilePath $node -ArgumentList 'dist/index.js' `
            -WorkingDirectory (Join-Path $RepoRoot 'server') -PassThru -NoNewWindow

        $ready = $false
        for ($attempt = 0; $attempt -lt 40; $attempt += 1) {
            if ($serverProcess.HasExited) {
                break
            }
            $health = Get-Health
            if ($null -ne $health -and $health.code -eq 0) {
                $ready = $true
                break
            }
            Start-Sleep -Milliseconds 500
        }
        if (-not $ready) {
            throw "服务启动失败或 /health 不可达：$BaseUrl"
        }
    }

    $health = Get-Health
    $capabilities = Get-Capabilities
    if ($null -eq $health -or $null -eq $capabilities) {
        Write-Host 'Health API: FAIL  /health 或 /api/v1/capabilities 不可用' -ForegroundColor Red
        exit 1
    }

    $database = $capabilities.database
    $redis = $capabilities.redis
    $maas = $capabilities.maas
    $mail = $capabilities.mail

    $dbPass = ($database.driver -eq 'POSTGRES' -and $database.connected -eq $true)
    $redisPass = (
        $redis.enabled -eq $true -and
        $redis.mode -eq 'REDIS' -and
        $redis.connected -eq $true
    )
    $maasPass = (
        $maas.providerType -eq 'MAAS' -and
        $maas.mode -eq 'MAAS' -and
        $maas.configured -eq $true
    )
    $mailPass = ($mail.enabled -eq $true -and $mail.mode -eq 'SMTP')

    Write-Host ''
    Write-Host '===== Huawei Cloud Dependency Verification =====' -ForegroundColor Cyan
    Write-Host "Health API: PASS  $BaseUrl/health"
    Write-Host 'Capabilities API: PASS  /api/v1/capabilities'
    Write-Host (Format-Status $dbPass "PostgreSQL (RDS): driver=$($database.driver) connected=$($database.connected)")
    Write-Host (Format-Status $redisPass "Redis (DCS): enabled=$($redis.enabled) mode=$($redis.mode) connected=$($redis.connected)")
    Write-Host (Format-Status $maasPass "MaaS: providerType=$($maas.providerType) mode=$($maas.mode) configured=$($maas.configured)")
    Write-Host (Format-Status $mailPass "Mail: enabled=$($mail.enabled) mode=$($mail.mode)")

    $cloudChecks = @($dbPass, $redisPass, $maasPass, $mailPass)
    $passedCloud = @($cloudChecks | Where-Object { $_ -eq $true }).Count
    $passed = 2 + $passedCloud
    $blocked = 4 - $passedCloud

    Write-Host ''
    Write-Host "VERIFY SUMMARY: PASS=$passed BLOCKED=$blocked FAIL=0" -ForegroundColor Yellow
    Write-Host 'No connection string, password or API key is printed by this script.'

    if ($blocked -gt 0) {
        Write-Host 'Cloud verification is incomplete: configure .env credentials and re-run.' -ForegroundColor Yellow
        exit 2
    }

    Write-Host 'All Huawei Cloud dependencies are connected.' -ForegroundColor Green
    exit 0
}
finally {
    if ($null -ne $serverProcess -and -not $serverProcess.HasExited) {
        Stop-Process -Id $serverProcess.Id -Force
        Write-Host 'Verification server stopped.' -ForegroundColor DarkGray
    }
}