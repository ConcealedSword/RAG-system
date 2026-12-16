param(
    [Parameter(Mandatory = $true)][ValidateSet('Initialize','Prepare','Activate','Cancel','CheckOwner','Finish')][string]$Mode,
    [string]$Timestamp,
    [switch]$UseLatestBackup,
    [string]$StateRoot = '',
    [string]$MachineId = '',
    [string]$LocalRoot = (Join-Path $env:LOCALAPPDATA 'RAGSystem')
)
$ErrorActionPreference = 'Stop'
if (-not $StateRoot) { $StateRoot = Join-Path $PSScriptRoot '../../..' }
$root = (Resolve-Path -LiteralPath $StateRoot).Path
$statePath = Join-Path $root 'portable-handoff.json'
$actionPath = Join-Path $root 'portable-handoff-action.txt'
$localPath = Join-Path $LocalRoot 'portable-handoff.json'
if (-not $MachineId) { $MachineId = (Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\Cryptography').MachineGuid }
if (-not $MachineId) { throw 'Cannot determine this computer identity.' }

function Save-Atomic($path, $content) {
    $temp = "$path.tmp"
    [System.IO.File]::WriteAllText($temp, $content, [System.Text.UTF8Encoding]::new($false))
    Move-Item -LiteralPath $temp -Destination $path -Force
}
function Save-State($state) { Save-Atomic $statePath ($state | ConvertTo-Json -Depth 8) }
function Save-Local($status, $stamp) {
    New-Item -ItemType Directory -Path $LocalRoot -Force | Out-Null
    Save-Atomic $localPath (@{status=$status; backup=$stamp; owner=$MachineId} | ConvertTo-Json)
}
function Get-BackupHashes($stamp) {
    if ($stamp -notmatch '^\d{8}T\d{6}Z$') { throw 'Invalid backup identifier.' }
    $base = Join-Path (Join-Path $root 'backup') $stamp
    $files = @('postgres.dump','minio.tar.gz','qdrant/chunks.snapshot','qdrant/images.snapshot')
    $qdir = Join-Path $base 'qdrant'
    if (Test-Path -LiteralPath $qdir) {
        $files += @(Get-ChildItem -LiteralPath $qdir -File -Filter '*.snapshot' | ForEach-Object { 'qdrant/' + $_.Name })
    }
    $hashes = @{}
    foreach ($name in ($files | Select-Object -Unique)) {
        $file = Join-Path $base $name
        if (-not (Test-Path -LiteralPath $file -PathType Leaf) -or (Get-Item -LiteralPath $file).Length -eq 0) { throw "Backup is missing $name." }
        $stream = [System.IO.File]::OpenRead($file)
        $sha = [System.Security.Cryptography.SHA256]::Create()
        try {
            $hashes[$name] = [BitConverter]::ToString($sha.ComputeHash($stream)).Replace('-', '')
        } finally {
            $sha.Dispose()
            $stream.Dispose()
        }
    }
    return $hashes
}
function Read-State {
    if (-not (Test-Path -LiteralPath $statePath -PathType Leaf)) { throw 'Portable handoff is not initialized. Do not start on another PC until the current PC has made a safe handoff.' }
    return Get-Content -Raw -LiteralPath $statePath | ConvertFrom-Json
}

switch ($Mode) {
    'Initialize' {
        if (Test-Path -LiteralPath $statePath) { throw 'Portable handoff is already initialized.' }
        Save-State @{status='running'; owner=$MachineId; backup=$null; hashes=$null}
        Save-Local 'running' $null
    }
    'Prepare' {
        if ($UseLatestBackup) {
            $state = if (Test-Path -LiteralPath $statePath) { Read-State }
            $backups = Get-ChildItem -LiteralPath (Join-Path $root 'backup') -Directory -ErrorAction SilentlyContinue |
                Where-Object Name -Match '^\d{8}T\d{6}Z$' | Sort-Object Name -Descending
            foreach ($backup in $backups) {
                try {
                    $hashes = Get-BackupHashes $backup.Name
                    if ($state -and $state.backup -eq $backup.Name -and $state.hashes) {
                        if (@($state.hashes.PSObject.Properties).Count -ne $hashes.Count) { throw 'Backup file list changed.' }
                        foreach ($name in $hashes.Keys) {
                            if ($state.hashes.$name -ne $hashes[$name]) { throw "Backup verification failed for $name." }
                        }
                    }
                } catch {
                    Write-Warning "Skipping backup $($backup.Name). $($_.Exception.Message)"
                    continue
                }
                Save-State @{status='restoring'; owner=$MachineId; backup=$backup.Name; hashes=$hashes}
                Save-Atomic $actionPath $backup.Name
                return
            }
            throw 'No complete backup was found on the M: drive. Startup stopped before restoring any data.'
        }
        $state = Read-State
        if ($state.status -eq 'running') {
            if ($state.owner -ne $MachineId) { throw 'Another PC did not complete its handoff. Reconnect the drive to that PC and stop the app safely.' }
            Save-Atomic $actionPath 'NONE'
        } elseif ($state.status -eq 'clean' -or ($state.status -eq 'restoring' -and $state.owner -eq $MachineId)) {
            $actual = Get-BackupHashes $state.backup
            $expected = $state.hashes
            foreach ($name in $actual.Keys) {
                if (-not $expected.PSObject.Properties[$name] -or $expected.$name -ne $actual[$name]) { throw "Backup verification failed for $name." }
            }
            foreach ($name in $expected.PSObject.Properties.Name) {
                if (-not $actual.ContainsKey($name)) { throw "Backup file $name is missing." }
            }
            $stamp = $state.backup
            $localKnown = $false
            if ($state.status -eq 'clean' -and (Test-Path -LiteralPath $localPath -PathType Leaf)) {
                try {
                    $local = Get-Content -Raw -LiteralPath $localPath | ConvertFrom-Json
                    $localKnown = $local.owner -eq $MachineId -and $local.status -eq 'clean'
                } catch { $localKnown = $false }
            }
            Save-State @{status='restoring'; owner=$MachineId; backup=$stamp; hashes=$actual}
            Save-Atomic $actionPath ("$stamp|" + $(if ($localKnown) { 'known' } else { 'unknown' }))
        } else { throw 'Another PC owns an unfinished restore or the handoff state is invalid. Startup stopped to protect your data.' }
    }
    'Activate' {
        $state = Read-State
        if ($state.status -ne 'restoring' -or $state.owner -ne $MachineId) { throw 'No matching restore is in progress.' }
        Save-State @{status='running'; owner=$MachineId; backup=$state.backup; hashes=$state.hashes}
        Save-Local 'running' $state.backup
    }
    'Cancel' {
        $state = Read-State
        if ($state.status -ne 'restoring' -or $state.owner -ne $MachineId) { throw 'No matching restore is in progress.' }
        Save-State @{status='clean'; owner=$MachineId; backup=$state.backup; hashes=$state.hashes}
    }
    'CheckOwner' {
        $state = Read-State
        if ($state.status -ne 'running' -or $state.owner -ne $MachineId) { throw 'This PC does not own the active handoff. No backup or shutdown was performed.' }
    }
    'Finish' {
        $state = Read-State
        if ($state.status -ne 'running' -or $state.owner -ne $MachineId) { throw 'This PC does not own the active handoff.' }
        $hashes = Get-BackupHashes $Timestamp
        Save-State @{status='clean'; owner=$MachineId; backup=$Timestamp; hashes=$hashes}
        Save-Local 'clean' $Timestamp
    }
}
