# Shared portability and environment discovery helpers for ORBIT scripts (Windows PowerShell 5.1+ compatible)

function Get-OrbitRoot {
    return (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
}

function Read-DotEnvMap {
    param([string]$RootDir)
    $map = @{}
    $envFile = Join-Path $RootDir '.env'
    if (-not (Test-Path $envFile)) { return $map }

    foreach ($rawLine in (Get-Content -Path $envFile -Encoding UTF8 -ErrorAction SilentlyContinue)) {
        $line = $rawLine.Trim()
        if (-not $line -or $line.StartsWith('#')) { continue }
        $idx = $line.IndexOf('=')
        if ($idx -lt 1) { continue }
        $key = $line.Substring(0, $idx).Trim()
        $val = $line.Substring($idx + 1).Trim()
        if (($val.StartsWith('"') -and $val.EndsWith('"')) -or ($val.StartsWith("'") -and $val.EndsWith("'"))) {
            if ($val.Length -ge 2) { $val = $val.Substring(1, $val.Length - 2) }
        }
        $map[$key] = $val
    }
    return $map
}

function Get-OrbitSetting {
    param(
        [hashtable]$EnvMap,
        [string]$Name,
        [string]$DefaultValue = ''
    )
    $procVal = [Environment]::GetEnvironmentVariable($Name)
    if (-not [string]::IsNullOrWhiteSpace($procVal)) { return $procVal.Trim() }
    if ($EnvMap -and $EnvMap.ContainsKey($Name) -and -not [string]::IsNullOrWhiteSpace($EnvMap[$Name])) {
        return $EnvMap[$Name].Trim()
    }
    return $DefaultValue
}

function Find-NodeRuntime {
    $nodeCmd = Get-Command node -ErrorAction SilentlyContinue
    if (-not $nodeCmd) {
        return @{ Found = $false; Error = 'Node.js is not installed or not in PATH. Install Node.js v20+ LTS from https://nodejs.org/' }
    }
    $rawVer = (& $nodeCmd.Source -v 2>$null).Trim()
    $clean = $rawVer.TrimStart('v')
    $parts = $clean.Split('.')
    $major = 0
    [void][int]::TryParse($parts[0], [ref]$major)
    if ($major -lt 20) {
        return @{
            Found   = $true
            Valid   = $false
            Path    = $nodeCmd.Source
            Version = $rawVer
            Error   = "Node.js $rawVer is too old. ORBIT requires Node.js >=20.0.0 (package.json engines.node)."
        }
    }
    $npmCmd = Get-Command npm.cmd -ErrorAction SilentlyContinue
    if (-not $npmCmd) { $npmCmd = Get-Command npm -ErrorAction SilentlyContinue }
    if (-not $npmCmd) {
        return @{ Found = $true; Valid = $false; Path = $nodeCmd.Source; Version = $rawVer; Error = 'npm was not found alongside Node.js.' }
    }
    $npmVer = (& $npmCmd.Source -v 2>$null).Trim()
    return @{
        Found      = $true
        Valid      = $true
        NodePath   = $nodeCmd.Source
        NpmPath    = $npmCmd.Source
        Version    = $rawVer
        NpmVersion = $npmVer
    }
}

function Test-RealPythonCandidate {
    param([string]$ExePath, [string[]]$PrefixArgs = @())
    if (-not $ExePath) { return $null }
    if ($ExePath -like '*\WindowsApps\python*.exe') { return $null }

    $prevEap = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    try {
        $probeScript = "import sys, json; print(json.dumps({'ver': list(sys.version_info[:3]), 'exe': sys.executable}))"
        $out = & $ExePath @PrefixArgs -W ignore -c $probeScript 2>$null
        $code = $LASTEXITCODE
        if ($code -ne 0 -or -not $out) { return $null }
        $info = ($out | Select-Object -Last 1) | ConvertFrom-Json
        $maj = [int]$info.ver[0]
        $min = [int]$info.ver[1]
        $pat = [int]$info.ver[2]
        return @{
            Executable = [string]$info.exe
            Major      = $maj
            Minor      = $min
            Patch      = $pat
            Version    = "$maj.$min.$pat"
            Compatible = ($maj -eq 3 -and $min -ge 10)
        }
    } catch {
        return $null
    } finally {
        $ErrorActionPreference = $prevEap
    }
}

function Find-SystemPython {
    # 1. Try Windows Python Launcher (`py`) preferring 3.12, 3.11, then default -3
    $pyLauncher = Get-Command py -ErrorAction SilentlyContinue
    if ($pyLauncher) {
        foreach ($tag in @('-3.12', '-3.13', '-3.11', '-3')) {
            $res = Test-RealPythonCandidate -ExePath $pyLauncher.Source -PrefixArgs @($tag)
            if ($res -and $res.Compatible) { return $res }
        }
    }

    # 2. Try python / python3 from PATH
    foreach ($name in @('python', 'python3')) {
        $cmd = Get-Command $name -ErrorAction SilentlyContinue
        if ($cmd) {
            $res = Test-RealPythonCandidate -ExePath $cmd.Source
            if ($res -and $res.Compatible) { return $res }
            if ($res) { $incompatibleFound = $res }
        }
    }

    # 3. Search standard Windows per-user and machine-wide Python folders
    $searchRoots = New-Object System.Collections.Generic.List[string]
    if ($env:LocalAppData) { $searchRoots.Add((Join-Path $env:LocalAppData 'Programs\Python')) }
    if ($env:ProgramFiles) { $searchRoots.Add($env:ProgramFiles) }
    foreach ($base in $searchRoots) {
        if ($base -and (Test-Path $base)) {
            Get-ChildItem -Path $base -Directory -Filter 'Python3*' -ErrorAction SilentlyContinue |
                Sort-Object Name -Descending |
                ForEach-Object {
                    $exe = Join-Path $_.FullName 'python.exe'
                    if (Test-Path $exe) {
                        $res = Test-RealPythonCandidate -ExePath $exe
                        if ($res -and $res.Compatible) { return $res }
                    }
                }
        }
    }

    if ($incompatibleFound) { return $incompatibleFound }
    return $null
}

function Get-VenvPythonPath {
    param([string]$RootDir)
    $primary = Join-Path $RootDir 'python_service\.venv\Scripts\python.exe'
    if (Test-Path $primary) { return $primary }
    $fallback = Join-Path $RootDir 'python_service\venv\Scripts\python.exe'
    if (Test-Path $fallback) { return $fallback }
    return $primary
}

function Get-CriticalPythonModules {
    return @(
        @{ Module = 'fastapi'; Package = 'fastapi' },
        @{ Module = 'uvicorn'; Package = 'uvicorn[standard]' },
        @{ Module = 'pydantic'; Package = 'pydantic' },
        @{ Module = 'httpx'; Package = 'httpx' },
        @{ Module = 'dotenv'; Package = 'python-dotenv' },
        @{ Module = 'pytest'; Package = 'pytest' },
        @{ Module = 'pypdf'; Package = 'pypdf' },
        @{ Module = 'docx'; Package = 'python-docx' },
        @{ Module = 'numpy'; Package = 'numpy' },
        @{ Module = 'cv2'; Package = 'opencv-python-headless' },
        @{ Module = 'pymupdf'; Package = 'pymupdf' },
        @{ Module = 'PIL'; Package = 'Pillow' },
        @{ Module = 'rapidocr_onnxruntime'; Package = 'rapidocr-onnxruntime' }
    )
}

function Test-PythonImports {
    param([string]$PythonExe)
    if (-not (Test-Path $PythonExe)) {
        return @{ Ok = $false; Missing = @(@{ Module = 'python'; Package = 'python_service\.venv missing' }) }
    }
    $modules = Get-CriticalPythonModules
    $modList = ($modules | ForEach-Object { "'$($_.Module)'" }) -join ', '
    $code = "import importlib, json, warnings; warnings.filterwarnings('ignore'); mods = [$modList]; missing = [];`nfor m in mods:`n    try: importlib.import_module(m)`n    except Exception: missing.append(m)`nprint(json.dumps(missing))"
    $prevEap = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    try {
        $raw = & $PythonExe -W ignore -c $code 2>$null
        $codeExit = $LASTEXITCODE
    } finally {
        $ErrorActionPreference = $prevEap
    }
    if ($codeExit -ne 0 -or -not $raw) {
        return @{ Ok = $false; Missing = $modules }
    }
    $lastLine = ($raw | Select-Object -Last 1)
    $parsedMissing = $lastLine | ConvertFrom-Json
    $missingMods = @()
    if ($parsedMissing) {
        foreach ($item in $parsedMissing) {
            $missingMods += [string]$item
        }
    }
    $missingDetails = @()
    foreach ($m in $missingMods) {
        $entry = $modules | Where-Object { $_.Module -eq $m } | Select-Object -First 1
        if ($entry) { $missingDetails += $entry }
    }
    return @{
        Ok      = ($missingDetails.Count -eq 0)
        Missing = $missingDetails
    }
}

function Find-PostgresTool {
    param([ValidateSet('psql.exe', 'pg_isready.exe')][string]$ToolName = 'psql.exe')

    $cmd = Get-Command $ToolName -ErrorAction SilentlyContinue
    if ($cmd) { return $cmd.Source }

    $candidates = New-Object System.Collections.Generic.List[string]
    if ($env:PG_BIN_DIR) {
        $candidates.Add((Join-Path $env:PG_BIN_DIR $ToolName))
    }
    foreach ($pf in @($env:ProgramFiles, ${env:ProgramFiles(x86)})) {
        if ($pf -and (Test-Path (Join-Path $pf 'PostgreSQL'))) {
            Get-ChildItem -Path (Join-Path $pf 'PostgreSQL') -Directory -ErrorAction SilentlyContinue |
                Sort-Object Name -Descending |
                ForEach-Object { $candidates.Add((Join-Path $_.FullName "bin\$ToolName")) }
        }
    }
    foreach ($drive in [System.IO.DriveInfo]::GetDrives() | Where-Object { $_.DriveType -eq 'Fixed' -and $_.IsReady }) {
        $root = $drive.RootDirectory.FullName
        foreach ($folder in @('PostgreSQL', 'postgre')) {
            $base = Join-Path $root $folder
            if (Test-Path $base) {
                $candidates.Add((Join-Path $base "bin\$ToolName"))
                Get-ChildItem -Path $base -Directory -ErrorAction SilentlyContinue |
                    Sort-Object Name -Descending |
                    ForEach-Object { $candidates.Add((Join-Path $_.FullName "bin\$ToolName")) }
            }
        }
    }
    foreach ($cand in $candidates) {
        if ($cand -and (Test-Path $cand)) { return $cand }
    }
    return $null
}

function Get-DatabaseEndpointFromUrl {
    param([string]$DatabaseUrl)
    $result = @{
        Configured    = (-not [string]::IsNullOrWhiteSpace($DatabaseUrl))
        IsPlaceholder = ($DatabaseUrl -like '*CHANGE_ME_STRONG_PASSWORD*')
        Host          = '127.0.0.1'
        Port          = 5432
        Database      = 'orbit'
    }
    if (-not $DatabaseUrl) { return $result }
    try {
        $uri = [System.Uri]$DatabaseUrl
        if ($uri.Host) { $result.Host = $uri.Host }
        if ($uri.Port -gt 0) { $result.Port = $uri.Port }
        $dbName = $uri.AbsolutePath.TrimStart('/')
        if ($dbName) { $result.Database = $dbName }
    } catch {
        # Keep safe defaults
    }
    return $result
}

function Test-TcpPort {
    param(
        [string]$HostName = '127.0.0.1',
        [int]$Port,
        [int]$TimeoutMs = 900
    )
    $client = New-Object System.Net.Sockets.TcpClient
    try {
        $iar = $client.BeginConnect($HostName, $Port, $null, $null)
        if (-not $iar.AsyncWaitHandle.WaitOne($TimeoutMs, $false)) {
            return $false
        }
        $client.EndConnect($iar)
        return $true
    } catch {
        return $false
    } finally {
        $client.Close()
    }
}

function Test-HttpEndpoint {
    param([string]$Url, [int]$TimeoutSec = 2)
    try {
        $resp = Invoke-WebRequest -Uri $Url -UseBasicParsing -TimeoutSec $TimeoutSec -ErrorAction Stop
        return @{ Reachable = $true; StatusCode = [int]$resp.StatusCode; Content = [string]$resp.Content }
    } catch {
        return @{ Reachable = $false; StatusCode = 0; Content = '' }
    }
}

function Get-FileSha256 {
    param([string]$Path)
    if (-not (Test-Path $Path)) { return '' }
    return (Get-FileHash -Path $Path -Algorithm SHA256).Hash
}
