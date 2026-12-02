#Requires -Version 5.1
$ErrorActionPreference = 'Stop'

$RepoRoot = Split-Path -Parent $PSScriptRoot
$DatasetPath = Join-Path $RepoRoot 'tests/datasets/pulse_eval_cases.json'
$ReportPath = Join-Path $RepoRoot 'docs/evaluation-baseline-offline.md'

$env:MAAS_PROVIDER_TYPE = 'NONE'
$env:MAAS_API_KEY = ''

Write-Host 'P-02 offline evaluation: MAAS_PROVIDER_TYPE=NONE (no MaaS network request)'
Push-Location $RepoRoot
try {
    & npx --no-install tsx server/tests/evaluate-offline.ts --dataset $DatasetPath --report $ReportPath
    $exitCode = $LASTEXITCODE
}
finally {
    Pop-Location
}

if ($exitCode -ne 0) {
    Write-Host "Offline evaluation FAILED with exit code $exitCode" -ForegroundColor Red
    exit $exitCode
}

Write-Host "Offline baseline report written: $ReportPath" -ForegroundColor Green