#Requires -Version 5.1
param(
    [int]$Port = 3110,
    [switch]$SkipBuild
)

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$OutputEncoding = [System.Text.Encoding]::UTF8
$RepoRoot = Split-Path -Parent $PSScriptRoot
$BaseUrl = "http://127.0.0.1:$Port"
$serverProcess = $null

function Assert-True {
    param([bool]$Condition, [string]$Message)
    if (-not $Condition) {
        throw "ASSERT FAILED: $Message"
    }
    Write-Host "  PASS  $Message" -ForegroundColor Green
}

function Assert-NoSecrets {
    param([string]$Text, [string]$Name)
    $patterns = @(
        'MAAS_API_KEY',
        'REDIS_PASSWORD',
        'MAIL_PASS',
        'SMTP_PASSWORD',
        'postgresql:\/\/[^:\s\/]+:[^@\s]+@'
    )
    foreach ($pattern in $patterns) {
        if ($Text -match $pattern) {
            throw "ASSERT FAILED: $Name 暴露疑似凭据字段：$pattern"
        }
    }
    Write-Host "  PASS  $Name 不含凭据字段" -ForegroundColor Green
}

function Invoke-Json {
    param([string]$Method, [string]$Path, [object]$Body)
    $params = @{
        Uri             = "$BaseUrl$Path"
        Method          = $Method
        TimeoutSec      = 30
        UseBasicParsing = $true
    }
    if ($null -ne $Body) {
        $json = $Body | ConvertTo-Json -Depth 10 -Compress
        $params.ContentType = 'application/json; charset=utf-8'
        $params.Body = [System.Text.Encoding]::UTF8.GetBytes($json)
    }
    $response = Invoke-WebRequest @params
    Assert-True ($response.StatusCode -eq 200) "HTTP 200 $Method $Path"
    $parsed = $response.Content | ConvertFrom-Json
    Assert-True ($parsed.code -eq 0) "$Method $Path 返回统一 code=0"
    Assert-True ([string]$parsed.traceId -ne '') "$Method $Path 返回 traceId"
    return $parsed
}

function Test-ContainerStatic {
    Write-Host ''
    Write-Host '===== Container Static Check =====' -ForegroundColor Cyan
    $dockerfilePath = Join-Path $RepoRoot 'Dockerfile'
    $composePath = Join-Path $RepoRoot 'docker-compose.yml'
    Assert-True (Test-Path $dockerfilePath) '根目录 Dockerfile 存在'
    Assert-True (Test-Path $composePath) '根目录 docker-compose.yml 存在'

    $dockerfile = Get-Content -Raw -LiteralPath $dockerfilePath
    Assert-True ($dockerfile.Contains('FROM node:22-alpine AS build')) 'Dockerfile 使用 Node 22 多阶段构建'
    Assert-True ($dockerfile.Contains('FROM node:22-alpine AS runtime')) 'Dockerfile 包含 runtime 阶段'
    Assert-True ($dockerfile.Contains('npm run build:web')) 'Dockerfile 构建 web'
    Assert-True ($dockerfile.Contains('npm run build:server')) 'Dockerfile 构建 server'
    Assert-True ($dockerfile.Contains('web/dist')) 'Dockerfile 复制 web/dist'
    Assert-True ($dockerfile.Contains('server/dist')) 'Dockerfile 复制 server/dist'
    Assert-True ($dockerfile.Contains('HEALTHCHECK')) 'Dockerfile 包含健康检查'

    $compose = Get-Content -Raw -LiteralPath $composePath
    Assert-True ($compose.Contains('postgres:16-alpine')) 'Compose 使用 PostgreSQL 16'
    Assert-True ($compose.Contains('redis:7-alpine')) 'Compose 使用 Redis 7'
    Assert-True ($compose.Contains('$$REDIS_PASSWORD')) 'Redis 启动命令使用环境变量认证'
    Assert-True ($compose.Contains('redis-cli')) 'Redis 健康检查使用 redis-cli'
    $literalSecret = $compose -match '(?m)^\s*(POSTGRES_PASSWORD|REDIS_PASSWORD|MAIL_PASS)\s*:\s*[^\$\s]'
    Assert-True (-not $literalSecret) 'Compose 密码字段全部为环境变量占位符'

    $docker = Get-Command docker -ErrorAction SilentlyContinue
    if (-not $docker) {
        Write-Host 'CONTAINER: BLOCKED - Docker 未安装，已完成 Dockerfile / docker-compose 静态校验' -ForegroundColor Yellow
        return
    }

    $previousPostgresPassword = $env:POSTGRES_PASSWORD
    $previousRedisPassword = $env:REDIS_PASSWORD
    $previousPostgresUser = $env:POSTGRES_USER
    $previousPostgresDb = $env:POSTGRES_DB
    try {
        $env:POSTGRES_PASSWORD = 'container-static-check'
        $env:REDIS_PASSWORD = 'container-static-check'
        $env:POSTGRES_USER = 'huaweipulse'
        $env:POSTGRES_DB = 'huaweipulse'
        Push-Location $RepoRoot
        try {
            & docker compose version | Out-Null
            if ($LASTEXITCODE -ne 0) {
                Write-Host 'CONTAINER: BLOCKED - docker compose 插件不可用，静态校验已通过' -ForegroundColor Yellow
                return
            }
            & docker compose config --quiet
            if ($LASTEXITCODE -ne 0) {
                throw 'docker compose config 校验失败'
            }
            Write-Host '  PASS  docker compose config --quiet' -ForegroundColor Green
        }
        finally {
            Pop-Location
        }
    }
    finally {
        $env:POSTGRES_PASSWORD = $previousPostgresPassword
        $env:REDIS_PASSWORD = $previousRedisPassword
        $env:POSTGRES_USER = $previousPostgresUser
        $env:POSTGRES_DB = $previousPostgresDb
    }
}

try {
    Test-ContainerStatic

    if (-not $SkipBuild) {
        Write-Host ''
        Write-Host '===== Build Web + Server =====' -ForegroundColor Cyan
        Push-Location $RepoRoot
        try {
            & npm run build
            if ($LASTEXITCODE -ne 0) {
                throw 'npm run build 失败'
            }
        }
        finally {
            Pop-Location
        }
    }

    $webIndex = Join-Path $RepoRoot 'web/dist/index.html'
    $serverEntry = Join-Path $RepoRoot 'server/dist/index.js'
    Assert-True (Test-Path $webIndex) 'web/dist/index.html 已生成'
    Assert-True (Test-Path $serverEntry) 'server/dist/index.js 已生成'

    $env:PORT = "$Port"
    $env:NODE_ENV = 'test'
    $env:DATABASE_URL = ''
    $env:REDIS_ENABLED = 'false'
    $env:MAIL_ENABLED = 'false'
    $env:CRON_ENABLED = 'false'
    $env:MAAS_PROVIDER_TYPE = 'NONE'
    $env:MAAS_API_KEY = ''

    Write-Host ''
    Write-Host '===== Start Single-Port Server =====' -ForegroundColor Cyan
    $node = (Get-Command node -ErrorAction Stop).Source
    $serverProcess = Start-Process -FilePath $node -ArgumentList 'dist/index.js' `
        -WorkingDirectory (Join-Path $RepoRoot 'server') -PassThru -NoNewWindow

    $ready = $false
    for ($attempt = 0; $attempt -lt 40; $attempt += 1) {
        if ($serverProcess.HasExited) {
            break
        }
        try {
            $probe = Invoke-RestMethod -Uri "$BaseUrl/health" -Method Get -TimeoutSec 2
            if ($probe.code -eq 0) {
                $ready = $true
                break
            }
        }
        catch {
            Start-Sleep -Milliseconds 500
        }
    }
    Assert-True $ready "单端口服务已在 $BaseUrl 启动"

    Write-Host ''
    Write-Host '===== Single-Port Static & SPA =====' -ForegroundColor Cyan
    $rootResponse = Invoke-WebRequest -Uri $BaseUrl -UseBasicParsing -TimeoutSec 10
    Assert-True ($rootResponse.StatusCode -eq 200) 'GET / 返回 200'
    Assert-True ($rootResponse.Content -match '<div id="app"></div>') 'GET / 返回 Vite React 挂载点'
    $spaResponse = Invoke-WebRequest -Uri "$BaseUrl/radar" -UseBasicParsing -TimeoutSec 10
    Assert-True ($spaResponse.StatusCode -eq 200) 'GET /radar 返回 200'
    Assert-True ($spaResponse.Content -match '<div id="app"></div>') 'SPA History 路由回退命中前端入口'

    Write-Host ''
    Write-Host '===== API Full-Chain Smoke =====' -ForegroundColor Cyan
    $health = Invoke-Json 'GET' '/health' $null
    Assert-True ($health.data.service -eq 'huaweipulse-agent') 'health.service 正确'
    Assert-True ($health.data.database.driver -eq 'MEMORY') '无 DATABASE_URL 时使用内存仓储'
    Assert-NoSecrets ($health | ConvertTo-Json -Depth 10) '/health'

    $capabilities = Invoke-Json 'GET' '/api/v1/capabilities' $null
    Assert-True ($capabilities.data.maas.mode -eq 'LOCAL_RULE') 'MaaS 默认 LOCAL_RULE'
    Assert-True ($capabilities.data.mail.mode -eq 'DRY_RUN') 'Mail 默认 DRY_RUN'
    Assert-True ($capabilities.data.features.delivery -eq $true) 'delivery 能力已声明'

    $collect = Invoke-Json 'POST' '/api/v1/items/collect' @{
        sourceCode = 'LOCAL_FIXTURE_DEMO'
    }
    Assert-True ($collect.data.inserted -eq 3) 'Fixture 采集新增 3 条'
    Assert-True ($collect.data.generationMode -eq 'LOCAL_RULE') '采集生成模式为 LOCAL_RULE'

    $items = Invoke-Json 'GET' '/api/v1/items?impactLevel=HIGH' $null
    Assert-True ($items.data.total -ge 1) 'HIGH 动态列表非空'
    Assert-True ([string](@($items.data.items)[0]).title -ne '') '动态包含标题'

    $subscription = Invoke-Json 'POST' '/api/v1/subscriptions' @{
        subscriberName  = 'E2E Checker'
        email           = 'e2e@example.com'
        techStacks      = @('RDS')
        minImpactLevel  = 'HIGH'
        digestFrequency = 'DAILY'
        active          = $true
    }
    $subscriptionId = [string]$subscription.data.id
    Assert-True ($subscriptionId -ne '') '订阅创建返回 ID'
    Assert-True ($subscription.data.email -eq 'e2e@example.com') '订阅邮箱已规范化'

    $testDelivery = Invoke-Json 'POST' '/api/v1/deliveries/test' @{
        subscriptionId = $subscriptionId
    }
    Assert-True ($testDelivery.data.status -eq 'DRY_RUN') '测试简报为 DRY_RUN'
    Assert-True ($testDelivery.data.htmlPreview -match 'HuaweiPulse Agent') '测试简报包含完整 HTML 模板'
    Assert-True ($testDelivery.data.htmlPreview -notmatch '<script') '测试简报未包含 script 标签'

    $dispatch = Invoke-Json 'POST' '/api/v1/deliveries/dispatch' @{}
    Assert-True ($dispatch.data.delivered -ge 1) '精准推送至少投递 1 条'
    Assert-True ($dispatch.data.dryRun -ge 1) '精准推送走 DRY_RUN'

    $deliveries = Invoke-Json 'GET' '/api/v1/deliveries' $null
    Assert-True ($deliveries.data.total -ge 1) '投递审计列表非空'
    $deliveryId = [string](@($deliveries.data.items)[0]).id
    Assert-True ($deliveryId -ne '') '投递记录包含 ID'
    $deliveryDetail = Invoke-Json 'GET' "/api/v1/deliveries/$deliveryId" $null
    Assert-True ($deliveryDetail.data.htmlPreview.Length -gt 100) '单条投递返回完整 html_preview'
    Assert-True ($deliveryDetail.data.htmlPreview -notmatch '<script') '投递 HTML 不含 script'
    Assert-NoSecrets ($deliveryDetail.data.htmlPreview) '投递 HTML'

    $answer = Invoke-Json 'POST' '/api/v1/ask' @{
        question = 'RDS ModelArts changes?'
    }
    Assert-True ($answer.data.generationMode -eq 'LOCAL_RULE') '问答生成模式为 LOCAL_RULE'
    Assert-True ([string]$answer.data.answer -ne '') '问答返回回答正文'
    Assert-True ($answer.data.citations.Count -ge 1) '问答返回引用条目'

    Write-Host ''
    Write-Host 'ALL API E2E CHECKS PASSED' -ForegroundColor Green
}
finally {
    if ($null -ne $serverProcess -and -not $serverProcess.HasExited) {
        Stop-Process -Id $serverProcess.Id -Force
        Write-Host 'Single-port server stopped.' -ForegroundColor DarkGray
    }
}