$ErrorActionPreference = 'Stop'
$scriptPath = Join-Path $PSScriptRoot '../backend/backup-service/backup_scripts/portable-state.ps1'
$root = Join-Path $env:TEMP ('rag-handoff-test-' + [guid]::NewGuid().ToString('N'))
$localA = Join-Path $root 'local-A'
$localB = Join-Path $root 'local-B'
$backup = Join-Path $root 'backup/20261204T000000Z/qdrant'
New-Item -ItemType Directory -Path $backup -Force | Out-Null
foreach ($file in @('postgres.dump','minio.tar.gz','qdrant/chunks.snapshot','qdrant/images.snapshot')) {
    [System.IO.File]::WriteAllText((Join-Path (Split-Path $backup -Parent) $file), 'test data')
}
& $scriptPath -Mode Initialize -StateRoot $root -MachineId 'PC-A' -LocalRoot $localA
& $scriptPath -Mode CheckOwner -StateRoot $root -MachineId 'PC-A' -LocalRoot $localA
$blocked = $false
try { & $scriptPath -Mode CheckOwner -StateRoot $root -MachineId 'PC-B' -LocalRoot $localB } catch { $blocked = $true }
if (-not $blocked) { throw 'A different PC must not start shutdown or backup.' }
& $scriptPath -Mode Prepare -StateRoot $root -MachineId 'PC-A' -LocalRoot $localA
if ((Get-Content -Raw (Join-Path $root 'portable-handoff-action.txt')) -ne 'NONE') { throw 'Current owner should not restore.' }
$blocked = $false
try { & $scriptPath -Mode Prepare -StateRoot $root -MachineId 'PC-B' -LocalRoot $localB } catch { $blocked = $true }
if (-not $blocked) { throw 'An unclean handoff must block another PC.' }
& $scriptPath -Mode Finish -StateRoot $root -MachineId 'PC-A' -Timestamp '20261204T000000Z' -LocalRoot $localA
& $scriptPath -Mode Prepare -StateRoot $root -MachineId 'PC-B' -LocalRoot $localB
if ((Get-Content -Raw (Join-Path $root 'portable-handoff-action.txt')) -ne '20261204T000000Z|unknown') { throw 'Clean handoff should request restore and flag unknown local state.' }
& $scriptPath -Mode Prepare -StateRoot $root -MachineId 'PC-B' -LocalRoot $localB
if ((Get-Content -Raw (Join-Path $root 'portable-handoff-action.txt')) -ne '20261204T000000Z|unknown') { throw 'Interrupted restore must require a cautious retry.' }
$blocked = $false
try { & $scriptPath -Mode Prepare -StateRoot $root -MachineId 'PC-A' -LocalRoot $localA } catch { $blocked = $true }
if (-not $blocked) { throw 'Another PC must not take over an interrupted restore.' }
& $scriptPath -Mode Cancel -StateRoot $root -MachineId 'PC-B' -LocalRoot $localB
& $scriptPath -Mode Prepare -StateRoot $root -MachineId 'PC-B' -LocalRoot $localB
& $scriptPath -Mode Activate -StateRoot $root -MachineId 'PC-B' -LocalRoot $localB
& $scriptPath -Mode Finish -StateRoot $root -MachineId 'PC-B' -Timestamp '20261204T000000Z' -LocalRoot $localB
[System.IO.File]::WriteAllText((Join-Path $root 'backup/20261204T000000Z/postgres.dump'), 'corrupt')
$blocked = $false
try { & $scriptPath -Mode Prepare -StateRoot $root -MachineId 'PC-A' -LocalRoot $localA } catch { $blocked = $true }
if (-not $blocked) { throw 'Changed backup must block restore.' }
Write-Output "PASS: same host, unclean handoff, clean handoff, interrupted restore, and corruption safeguards. Fixtures: $root"

# Startup recovery follows the newest complete backup despite a stale owner.
$latest = Join-Path $root 'backup/20261204T010000Z'
Copy-Item -LiteralPath (Join-Path $root 'backup/20261204T000000Z') -Destination $latest -Recurse
[System.IO.File]::WriteAllText((Join-Path $latest 'postgres.dump'), 'newer backup data')
New-Item -ItemType Directory -Path (Join-Path $root 'backup/20261204T020000Z') | Out-Null
& $scriptPath -Mode Prepare -UseLatestBackup -StateRoot $root -MachineId 'PC-A' -LocalRoot $localA
if ((Get-Content -Raw (Join-Path $root 'portable-handoff-action.txt')) -ne '20261204T010000Z') { throw 'Recovery must pick the newest complete backup.' }
& $scriptPath -Mode Activate -StateRoot $root -MachineId 'PC-A' -LocalRoot $localA
& $scriptPath -Mode Prepare -UseLatestBackup -StateRoot $root -MachineId 'PC-B' -LocalRoot $localB
& $scriptPath -Mode Activate -StateRoot $root -MachineId 'PC-B' -LocalRoot $localB
& $scriptPath -Mode CheckOwner -StateRoot $root -MachineId 'PC-B' -LocalRoot $localB
Write-Output 'PASS: latest complete backup selected and startup recovered from a stale owner.'
