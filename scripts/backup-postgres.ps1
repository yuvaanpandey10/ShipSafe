param(
    [Parameter(Mandatory = $true)]
    [string]$OutputFile
)

$ErrorActionPreference = "Stop"

if ([string]::IsNullOrWhiteSpace($env:DATABASE_URL)) {
    throw "DATABASE_URL is required."
}

if ([string]::IsNullOrWhiteSpace($OutputFile)) {
    throw "OutputFile is required."
}

& pg_dump --format=custom --no-owner --no-acl --file="$OutputFile" "$env:DATABASE_URL"
if ($LASTEXITCODE -ne 0) {
    throw "pg_dump failed with exit code $LASTEXITCODE."
}

$backup = Get-Item -LiteralPath $OutputFile -ErrorAction Stop
if ($backup.Length -le 0) {
    throw "The backup file is empty."
}

Write-Host "PostgreSQL backup created: $OutputFile ($($backup.Length) bytes)"
