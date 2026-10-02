# Build and run the full stack with Docker
# Usage: .\scripts\docker_test.ps1

$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot\..

Write-Host "Building images..."
docker compose build
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Write-Host "Verifying frontend production build..."
docker compose --profile test run --rm --no-deps frontend-build
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Write-Host "Starting database, API, and frontend..."
docker compose up -d db api frontend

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

Write-Host "Waiting for frontend..."
for ($i = 1; $i -le 30; $i++) {
    try {
        $r = Invoke-WebRequest -Uri "http://localhost:5173/" -UseBasicParsing -TimeoutSec 2
        if ($r.StatusCode -eq 200) { break }
    } catch {}
    if ($i -eq 30) {
        Write-Host "Frontend did not start in time. Logs:"
        docker compose logs frontend
        exit 1
    }
    Start-Sleep -Seconds 2
}

Write-Host "Verifying frontend API proxy..."
$r = Invoke-WebRequest -Uri "http://localhost:5173/api/health" -UseBasicParsing -TimeoutSec 5
if ($r.StatusCode -ne 200) { exit 1 }

Write-Host "Running unit tests (pytest)..."
docker compose --profile test run --rm test
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Write-Host "Running smoke tests..."
docker compose --profile test run --rm smoke
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Write-Host ""
Write-Host "All Docker tests passed."
Write-Host "Frontend: http://localhost:5173"
Write-Host "API docs: http://localhost:8000/docs"
Write-Host "Stop with: docker compose down"
