param(
    [switch]$KeepWork
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
Push-Location $root
try {
    if (-not (Test-Path (Join-Path $root 'node_modules\.bin\electron-vite.cmd'))) {
        throw "Зависимости не установлены. Сначала выполните: npm install"
    }

    npm.cmd run build
    if ($LASTEXITCODE -ne 0) { throw "electron-vite build failed with exit code $LASTEXITCODE" }

    & (Join-Path $root 'node_modules\.bin\electron-builder.cmd') --win portable --x64
    if ($LASTEXITCODE -ne 0) { throw "electron-builder failed with exit code $LASTEXITCODE" }

    $artifact = Join-Path $root 'release\ExboSwitch.exe'
    if (-not (Test-Path $artifact)) { throw "Portable build not found: $artifact" }

    $running = Get-Process -Name ExboSwitch -ErrorAction SilentlyContinue
    if ($running) {
        Write-Host "Closing the running ExboSwitch before copying the new build..."
        $running | Stop-Process -Force
        Start-Sleep -Milliseconds 500
    }

    Copy-Item -LiteralPath $artifact -Destination (Join-Path $root 'ExboSwitch.exe') -Force
    Write-Host "Built: $root\ExboSwitch.exe"

    if (-not $KeepWork) {
        Remove-Item -LiteralPath (Join-Path $root 'release') -Recurse -Force -ErrorAction SilentlyContinue
    }
}
finally {
    Pop-Location
}
