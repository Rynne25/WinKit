param(
    [switch]$SkipWeb,
    [switch]$SkipTests,
    [switch]$DryRun
)

$ErrorActionPreference = "Stop"

$VaultRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
$WebDir = Join-Path $VaultRoot "crates\vault-web"
$WorkerDir = Join-Path $VaultRoot "crates\vault-worker"
$WranglerConfig = Join-Path $WorkerDir "wrangler.jsonc"
$WranglerExample = Join-Path $WorkerDir "wrangler.jsonc.example"

function Test-CommandExists {
    param([string]$Name)
    return $null -ne (Get-Command $Name -ErrorAction SilentlyContinue)
}

Write-Host "=== 2FA Vault Deploy (packages/vault) ===" -ForegroundColor Cyan

if (-not (Test-Path -LiteralPath $WranglerConfig)) {
    Write-Host "Missing Wrangler config: $WranglerConfig" -ForegroundColor Red
    Write-Host "Copy the example config and fill in your domain, zone_id, and database_id:" -ForegroundColor Yellow
    Write-Host "  Copy-Item `"$WranglerExample`" `"$WranglerConfig`"" -ForegroundColor Yellow
    exit 1
}

# Prefer GNU toolchain on Windows when installed alongside MinGW-w64 (matches README).
$MingwBin = "C:\tools\mingw64\bin"
$UseGnuToolchain = $false
if (Test-Path -LiteralPath $MingwBin) {
    if ($env:Path -notlike "*$MingwBin*") {
        $env:Path = "$MingwBin;$env:Path"
    }
    if (Test-CommandExists "rustup") {
        $toolchains = & rustup toolchain list 2>$null
        if ($toolchains -match "stable-x86_64-pc-windows-gnu") {
            $env:RUSTUP_TOOLCHAIN = "stable-x86_64-pc-windows-gnu"
            $UseGnuToolchain = $true
            Write-Host "Using toolchain: stable-x86_64-pc-windows-gnu ($MingwBin)" -ForegroundColor DarkCyan
        }
    }
}

$MissingTools = @()
if (-not (Test-CommandExists "cargo")) { $MissingTools += "cargo" }
if (-not (Test-CommandExists "rustup")) { $MissingTools += "rustup" }
if (-not $SkipWeb -and -not (Test-CommandExists "trunk")) { $MissingTools += "trunk" }
if (-not (Test-CommandExists "npx")) { $MissingTools += "npx" }

$WasmTargetInstalled = $false
if (Test-CommandExists "rustup") {
    $targets = & rustup target list --installed 2>$null
    if ($targets -match "wasm32-unknown-unknown") {
        $WasmTargetInstalled = $true
    }
}

if (-not $WasmTargetInstalled) {
    Write-Host "NOTE: Rust target 'wasm32-unknown-unknown' does not appear to be installed for the active toolchain." -ForegroundColor Yellow
    Write-Host "      Install with: rustup target add wasm32-unknown-unknown" -ForegroundColor Yellow
}

if ($MissingTools.Count -gt 0) {
    Write-Host "Missing required tool(s): $($MissingTools -join ', ')" -ForegroundColor Red
    if ($DryRun) {
        Write-Host "[DryRun] Exiting after tool check." -ForegroundColor Yellow
    }
    exit 1
}

if ($DryRun) {
    Write-Host "[DryRun] Config OK: $WranglerConfig" -ForegroundColor Green
    Write-Host "[DryRun] Toolchain: $(if ($UseGnuToolchain) { 'stable-x86_64-pc-windows-gnu' } else { 'default' })" -ForegroundColor Green
    Write-Host "[DryRun] wasm32-unknown-unknown: $WasmTargetInstalled" -ForegroundColor Green
    Write-Host "[DryRun] Planned steps:" -ForegroundColor Cyan
    if (-not $SkipTests) {
        Write-Host "  1. cargo test -p vault-core -p vault-worker (in $VaultRoot)"
    } else {
        Write-Host "  1. [skipped] tests"
    }
    if (-not $SkipWeb) {
        Write-Host "  2. trunk build --release (in $WebDir)"
    } else {
        Write-Host "  2. [skipped] web build"
    }
    Write-Host "  3. npx wrangler deploy (in $WorkerDir)"
    exit 0
}

Push-Location $VaultRoot
try {
    if (-not $SkipTests) {
        Write-Host "--> Running tests: cargo test -p vault-core -p vault-worker" -ForegroundColor Cyan
        & cargo test -p vault-core -p vault-worker
        if ($LASTEXITCODE -ne 0) {
            throw "Tests failed with exit code $LASTEXITCODE"
        }
    } else {
        Write-Host "--> Skipping tests (-SkipTests)" -ForegroundColor Yellow
    }

    if (-not $SkipWeb) {
        Write-Host "--> Building web frontend: trunk build --release" -ForegroundColor Cyan
        Push-Location $WebDir
        try {
            & trunk build --release
            if ($LASTEXITCODE -ne 0) {
                throw "trunk build failed with exit code $LASTEXITCODE"
            }
        } finally {
            Pop-Location
        }
    } else {
        Write-Host "--> Skipping web build (-SkipWeb)" -ForegroundColor Yellow
    }

    Write-Host "--> Deploying Cloudflare Worker: npx wrangler deploy" -ForegroundColor Cyan
    Push-Location $WorkerDir
    try {
        & npx wrangler deploy
        if ($LASTEXITCODE -ne 0) {
            throw "wrangler deploy failed with exit code $LASTEXITCODE"
        }
    } finally {
        Pop-Location
    }

    Write-Host "=== Deploy completed successfully ===" -ForegroundColor Green
} finally {
    Pop-Location
}
