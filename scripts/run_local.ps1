# Start LinkTrace locally (SQLite dev mode — no Docker/Postgres required)
# Usage: .\scripts\run_local.ps1

$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot\..

if (-not (Test-Path .env)) {
    Copy-Item .env.example .env
    Write-Host "Created .env from .env.example"
}

# Use SQLite for easy local dev unless DATABASE_URL is already set in the shell
if (-not $env:DATABASE_URL) {
    $env:DATABASE_URL = "sqlite:///./linktrace.db"
    Write-Host "Using SQLite: $env:DATABASE_URL"
    Write-Host "To use Postgres instead, set DATABASE_URL in .env and run: py -m alembic upgrade head"
}

Write-Host "Starting server at http://127.0.0.1:8000"
Write-Host "API docs:     http://127.0.0.1:8000/docs"
Write-Host "View DB:      py scripts/view_db.py"
Write-Host "Smoke tests:  py scripts/smoke_test.py"
Write-Host ""

py -m uvicorn app.main:app --reload
