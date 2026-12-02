#Requires -Version 5.1
$ErrorActionPreference = 'Stop'

$RepoRoot = Split-Path -Parent $PSScriptRoot
Set-Location $RepoRoot

$script:Results = New-Object System.Collections.Generic.List[object]

function Write-Section {
    param([string]$Name)
    Write-Host ''
    Write-Host "===== $Name =====" -ForegroundColor Cyan
}

function Add-Result {
    param([string]$Name, [string]$Status)
    $script:Results.Add([pscustomobject]@{ Gate = $Name; Status = $Status })
}

function Invoke-Gate {
    param([string]$Name, [scriptblock]$Action)
    Write-Section $Name
    try {
        $global:LASTEXITCODE = 0
        & $Action
        if ($global:LASTEXITCODE -ne 0) {
            throw "命令退出码 $global:LASTEXITCODE"
        }
        Write-Host "PASSED: $Name" -ForegroundColor Green
        Add-Result $Name 'PASSED'
    }
    catch {
        Write-Host "FAILED: $Name -> $($_.Exception.Message)" -ForegroundColor Red
        Add-Result $Name 'FAILED'
    }
}

function Invoke-SecretsGuard {
    $excludedDirNames = @(
        'node_modules', '.git', 'dist', 'coverage',
        '.auto-deploy', '.security', '.codeartsdoer'
    )
    $excludedFileNames = @('.env', '.env.local', 'package-lock.json')
    $textExtensions = @(
        '.ts', '.tsx', '.js', '.mjs', '.cjs', '.json', '.sql',
        '.ps1', '.sh', '.md', '.yml', '.yaml', '.txt', '.html',
        '.css', '.example'
    )

    $patterns = @(
        @{ Name = 'Private Key'; Regex = '-----BEGIN (RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----' },
        @{ Name = 'Huawei Cloud AK/SK'; Regex = '(?i)(hw_access_key|hw_secret_key|access_key_id|secret_access_key)\s*[:=]\s*["'']?[A-Za-z0-9/+]{16,}' },
        @{ Name = 'MaaS API Key'; Regex = '(?i)MAAS_API_KEY\s*=\s*(?!<|\$|["'']?\s*$)[^\s"'']{8,}' },
        @{ Name = 'Database Password'; Regex = '(?i)postgres(?:ql)?://[^:\s/]+:(?!<|\$)[^@\s]{3,}@' },
        @{ Name = 'SMTP Credential'; Regex = '(?i)(MAIL_PASS|MAIL_PASSWORD|SMTP_PASSWORD)\s*=\s*(?!<|\$|["'']?\s*$)[^\s"'']{6,}' },
        @{ Name = 'Redis Password'; Regex = '(?i)REDIS_PASSWORD\s*=\s*(?!<|\$|["'']?\s*$)[^\s"'']{6,}' },
        @{ Name = 'Generic API Token'; Regex = '(?i)\bsk-[A-Za-z0-9]{20,}\b' }
    )

    $violations = New-Object System.Collections.Generic.List[string]
    $files = Get-ChildItem -Path $RepoRoot -Recurse -File -Force -ErrorAction SilentlyContinue

    foreach ($file in $files) {
        $relative = $file.FullName.Substring($RepoRoot.Length) -replace '^[\\/]+', ''
        $segments = $relative -split '[\\/]'
        $skip = $false
        foreach ($segment in $segments) {
            if ($excludedDirNames -contains $segment) {
                $skip = $true
                break
            }
        }
        if ($skip) { continue }
        if ($excludedFileNames -contains $file.Name) { continue }

        $extension = [System.IO.Path]::GetExtension($file.Name).ToLowerInvariant()
        $isConfigFile = @('Dockerfile', '.dockerignore', 'docker-compose.yml') -contains $file.Name
        if (($textExtensions -notcontains $extension) -and (-not $isConfigFile)) { continue }
        if ($file.Length -gt 1048576) { continue }

        $lines = @(Get-Content -LiteralPath $file.FullName -ErrorAction SilentlyContinue)
        for ($index = 0; $index -lt $lines.Count; $index++) {
            $line = $lines[$index]
            if ($null -eq $line) { continue }
            foreach ($pattern in $patterns) {
                if ($line -match $pattern.Regex) {
                    $violations.Add("$relative : line $($index + 1) : $($pattern.Name)")
                    break
                }
            }
        }
    }

    if ($violations.Count -gt 0) {
        Write-Host '发现疑似明文凭据（仅显示位置，不回显内容）：' -ForegroundColor Red
        foreach ($violation in $violations) {
            Write-Host "  - $violation"
        }
        throw "Secrets Guard 命中 $($violations.Count) 处疑似凭据"
    }

    Write-Host '未发现明文凭据、私钥或真实连接串。'
}

Invoke-Gate 'Secrets Guard' { Invoke-SecretsGuard }
Invoke-Gate 'Server Typecheck' { npm run typecheck --workspace @huaweipulse/server }
Invoke-Gate 'Server Lint' { npm run lint --workspace @huaweipulse/server }
Invoke-Gate 'Server Tests' { npm run test --workspace @huaweipulse/server }
Invoke-Gate 'Web Typecheck' { npm run typecheck --workspace @huaweipulse/web }
Invoke-Gate 'Web Lint' { npm run lint --workspace @huaweipulse/web }
Invoke-Gate 'Web Build' { npm run build --workspace @huaweipulse/web }

Write-Host ''
Write-Host '===== Gate Summary =====' -ForegroundColor Cyan
$script:Results | Format-Table -AutoSize | Out-Host

$failed = @($script:Results | Where-Object { $_.Status -eq 'FAILED' })
if ($failed.Count -gt 0) {
    Write-Host "$($failed.Count) 项门禁失败" -ForegroundColor Red
    exit 1
}

Write-Host 'ALL GATES PASSED' -ForegroundColor Green
exit 0