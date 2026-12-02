#Requires -Version 5.1
param(
    [ValidateSet('NONE', 'MAAS')]
    [string]$ProviderType = 'NONE',
    [string]$ReportPath = ''
)

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$OutputEncoding = [System.Text.Encoding]::UTF8

$RepoRoot = Split-Path -Parent $PSScriptRoot
$DatasetPath = Join-Path $RepoRoot 'tests/datasets/pulse_eval_cases.json'
$ProviderType = $ProviderType.ToUpperInvariant()

function Import-DotEnv {
    $envPath = Join-Path $RepoRoot '.env'
    if (-not (Test-Path $envPath)) {
        return
    }
    Get-Content -LiteralPath $envPath | ForEach-Object {
        $line = $_.Trim()
        if ($line.Length -eq 0 -or $line.StartsWith('#')) {
            return
        }
        $line = $line -replace '^export\s+', ''
        if ($line -match '^([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$') {
            $name = $Matches[1]
            $value = $Matches[2].Trim()
            if (
                $value.Length -ge 2 -and
                (($value.StartsWith('"') -and $value.EndsWith('"')) -or
                ($value.StartsWith("'") -and $value.EndsWith("'")))
            ) {
                $value = $value.Substring(1, $value.Length - 2)
            }
            if ([string]::IsNullOrEmpty([Environment]::GetEnvironmentVariable($name, 'Process'))) {
                [Environment]::SetEnvironmentVariable($name, $value, 'Process')
            }
        }
    }
}

function Test-ConfiguredValue {
    param([string]$Value)
    if ([string]::IsNullOrWhiteSpace($Value)) {
        return $false
    }
    if ($Value.StartsWith('<') -or $Value -match '^(?i)(changeme|your[_-]?api[_-]?key|replace[_-]?me)$') {
        return $false
    }
    return $true
}

Import-DotEnv

if ([string]::IsNullOrWhiteSpace($ReportPath)) {
    if ($ProviderType -eq 'MAAS') {
        $ReportPath = Join-Path $RepoRoot 'docs/evaluation-report.md'
    }
    else {
        $ReportPath = Join-Path $RepoRoot 'docs/evaluation-baseline-offline.md'
    }
}
elseif (-not [System.IO.Path]::IsPathRooted($ReportPath)) {
    $ReportPath = Join-Path $RepoRoot $ReportPath
}

Push-Location $RepoRoot
try {
    if ($ProviderType -eq 'NONE') {
        $env:MAAS_PROVIDER_TYPE = 'NONE'
        $env:MAAS_API_KEY = ''
        Write-Host 'Evaluation mode=NONE generationMode=LOCAL_RULE (no MaaS network request)'
        & npx --no-install tsx server/tests/evaluate-offline.ts `
            --dataset $DatasetPath --report $ReportPath
        $exitCode = $LASTEXITCODE
    }
    else {
        $apiKey = [Environment]::GetEnvironmentVariable('MAAS_API_KEY', 'Process')
        if (-not (Test-ConfiguredValue $apiKey)) {
            Write-Host 'MaaS A/B evaluation BLOCKED: MAAS_API_KEY is not configured.' -ForegroundColor Red
            Write-Host 'Set MAAS_API_KEY in the process environment or local .env, then re-run with -ProviderType MAAS.'
            exit 2
        }

        $endpointUrl = [Environment]::GetEnvironmentVariable('MAAS_ENDPOINT_URL', 'Process')
        if (-not (Test-ConfiguredValue $endpointUrl)) {
            Write-Host 'MaaS A/B evaluation BLOCKED: MAAS_ENDPOINT_URL is not configured.' -ForegroundColor Red
            exit 2
        }

        $model = [Environment]::GetEnvironmentVariable('MAAS_MODEL', 'Process')
        if ([string]::IsNullOrWhiteSpace($model)) {
            $model = 'default'
        }

        $env:MAAS_PROVIDER_TYPE = 'MAAS'
        Write-Host "Evaluation mode=MAAS configured=true model=$model (API key is never printed)"
        & npx --no-install tsx server/tests/evaluate-maas.ts `
            --dataset $DatasetPath --report $ReportPath
        $exitCode = $LASTEXITCODE
    }
}
finally {
    Pop-Location
}

if ($exitCode -ne 0) {
    Write-Host "Evaluation FAILED with exit code $exitCode" -ForegroundColor Red
    exit $exitCode
}

Write-Host "Evaluation report written: $ReportPath" -ForegroundColor Green