$ErrorActionPreference = 'Stop'
Set-Location (Resolve-Path (Join-Path $PSScriptRoot '..\..'))

Write-Host ''
Write-Host '  =============================================' -ForegroundColor Cyan
Write-Host '    ORBIT - Automatic PostgreSQL Setup' -ForegroundColor Cyan
Write-Host '  =============================================' -ForegroundColor Cyan
Write-Host ''

# 1. Locate psql.exe dynamically across PATH and standard PostgreSQL installations
function Find-PsqlExecutable {
    $psqlCmd = Get-Command psql -ErrorAction SilentlyContinue
    if ($psqlCmd) { return $psqlCmd.Source }

    $candidates = New-Object System.Collections.Generic.List[string]
    if ($env:PG_BIN_DIR) {
        $candidates.Add((Join-Path $env:PG_BIN_DIR 'psql.exe'))
    }
    foreach ($pf in @($env:ProgramFiles, ${env:ProgramFiles(x86)})) {
        if ($pf -and (Test-Path (Join-Path $pf 'PostgreSQL'))) {
            Get-ChildItem -Path (Join-Path $pf 'PostgreSQL') -Directory -ErrorAction SilentlyContinue |
                Sort-Object Name -Descending |
                ForEach-Object { $candidates.Add((Join-Path $_.FullName 'bin\psql.exe')) }
        }
    }
    foreach ($drive in [System.IO.DriveInfo]::GetDrives() | Where-Object { $_.DriveType -eq 'Fixed' -and $_.IsReady }) {
        $root = $drive.RootDirectory.FullName
        foreach ($folder in @('PostgreSQL', 'postgre', 'Program Files\PostgreSQL')) {
            $base = Join-Path $root $folder
            if (Test-Path $base) {
                $direct = Join-Path $base 'bin\psql.exe'
                if (Test-Path $direct) { $candidates.Add($direct) }
                Get-ChildItem -Path $base -Directory -ErrorAction SilentlyContinue |
                    Sort-Object Name -Descending |
                    ForEach-Object { $candidates.Add((Join-Path $_.FullName 'bin\psql.exe')) }
            }
        }
    }
    foreach ($cand in $candidates) {
        if ($cand -and (Test-Path $cand)) { return $cand }
    }
    return $null
}

$psqlExe = Find-PsqlExecutable

if (-not $psqlExe) {
    Write-Host '  [ERROR] psql.exe was not found in PATH or any standard PostgreSQL installation directory.' -ForegroundColor Red
    Write-Host '  Install PostgreSQL (https://www.postgresql.org/download/windows/) or add its bin folder to PATH.' -ForegroundColor Yellow
    exit 1
}

# 2. Ensure .env exists (with generated INTERNAL_API_KEY)
if (-not (Test-Path '.env')) {
    Write-Host '  [1/4] Creating .env file...' -ForegroundColor Yellow
    npm run env:init
    if ($LASTEXITCODE -ne 0) {
        Write-Host '  [ERROR] Could not create .env file.' -ForegroundColor Red
        exit 1
    }
}

# 3. Generate a strong random alphanumeric password for the orbit_app role
$alphabet = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'
$bytes = New-Object byte[] 24
$rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
$rng.GetBytes($bytes)
$rng.Dispose()
$appPassword = -join ($bytes | ForEach-Object { $alphabet[$_ % $alphabet.Length] })

# 4. Ask ONCE for the postgres superuser password (hidden, never saved or logged)
Write-Host '  Enter the password you created when installing PostgreSQL (user: postgres).'
Write-Host '  (Characters will NOT appear as you type — that is normal.)' -ForegroundColor DarkGray
$securePw = Read-Host -Prompt '  postgres password' -AsSecureString
$bstr = [System.Runtime.InteropServices.Marshal]::SecureStringToBSTR($securePw)

try {
    $env:PGPASSWORD = [System.Runtime.InteropServices.Marshal]::PtrToStringBSTR($bstr)

    Write-Host ''
    Write-Host '  [2/4] Creating orbit_app role and orbit database...' -ForegroundColor Yellow
    & $psqlExe -v ON_ERROR_STOP=1 -U postgres -d postgres -h 127.0.0.1 -p 5432 -v "orbit_app_password=$appPassword" -f 'server/scripts/setup-db.sql'
    if ($LASTEXITCODE -ne 0) {
        Write-Host ''
        Write-Host '  [ERROR] PostgreSQL setup failed.' -ForegroundColor Red
        Write-Host '  If it said "password authentication failed", re-run this script with the right postgres password.' -ForegroundColor Yellow
        exit 1
    }
}
finally {
    if ($bstr -ne [IntPtr]::Zero) {
        [System.Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr)
    }
    Remove-Item Env:PGPASSWORD -ErrorAction SilentlyContinue
}

# 5. Update DATABASE_URL in .env cleanly without touching other lines
Write-Host '  [3/4] Updating DATABASE_URL in .env...' -ForegroundColor Yellow
$newDbUrl = "DATABASE_URL=postgresql://orbit_app:$appPassword@127.0.0.1:5432/orbit"
$lines = Get-Content -Path '.env' -Encoding UTF8
$updated = $false
$outLines = foreach ($line in $lines) {
    if ($line -match '^DATABASE_URL=') {
        $updated = $true
        $newDbUrl
    } else {
        $line
    }
}
if (-not $updated) {
    $outLines = @($outLines) + $newDbUrl
}
[System.IO.File]::WriteAllLines((Join-Path (Get-Location) '.env'), [string[]]$outLines, (New-Object System.Text.UTF8Encoding($false)))
$appPassword = $null
$newDbUrl = $null

# 6. Run schema migrations
Write-Host '  [4/4] Creating PostgreSQL tables (db:migrate)...' -ForegroundColor Yellow
npm run db:migrate
if ($LASTEXITCODE -ne 0) {
    Write-Host '  [ERROR] Schema migration failed.' -ForegroundColor Red
    exit 1
}

Write-Host ''
Write-Host '  =============================================' -ForegroundColor Green
Write-Host '    DONE! PostgreSQL is connected & ready.' -ForegroundColor Green
Write-Host '    Now run:  ./s.bat' -ForegroundColor Green
Write-Host '  =============================================' -ForegroundColor Green
Write-Host ''
