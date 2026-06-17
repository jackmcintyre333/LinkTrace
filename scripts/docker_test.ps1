# Build and run the full stack with Docker
# Usage: .\scripts\docker_test.ps1

$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot\..

Write-Host "Building images..."
docker compose build

Write-Host "Starting database and API..."
docker compose up -d db api

Write-Host "Waiting for API..."
for ($i = 1; $i -le 30; $i++) {
    try {
        $r = Invoke-WebRequest -Uri "http://localhost:8000/health" -UseBasicParsing -TimeoutSec 2
        if ($r.StatusCode -eq 200) { break }
    } catch {}
    if ($i -eq 30) {
        Write-Host "API did not start in time. Logs:"
        docker compose logs api
        exit 1
    }
    Start-Sleep -Seconds 2
}

Write-Host "Running unit tests (pytest)..."
docker compose --profile test run --rm test
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Write-Host "Running smoke tests..."
docker compose --profile test run --rm smoke
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Write-Host ""
Write-Host "All Docker tests passed."
Write-Host "API running at http://localhost:8000/docs"
Write-Host "Stop with: docker compose down"
