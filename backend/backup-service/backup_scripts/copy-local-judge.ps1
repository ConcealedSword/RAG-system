# Copy the existing native Ollama judge into portable Ollama, verifying every blob.
$ErrorActionPreference = 'Stop'
$sourceRoot = Join-Path $env:USERPROFILE '.ollama/models'
$targetRoot = 'M:\Personal Projects\Portable-Ollama\models\models'
$sourceManifest = Join-Path $sourceRoot 'manifests/registry.ollama.ai/library/gpt-oss/20b'
$manifest = Get-Content -Raw -LiteralPath $sourceManifest | ConvertFrom-Json
$destinationBlobs = Join-Path $targetRoot 'blobs'
if (-not (Test-Path -LiteralPath $destinationBlobs -PathType Container)) { throw 'Portable Ollama model store not found.' }
foreach ($layer in (@($manifest.config) + @($manifest.layers))) {
    $digest = [string]$layer.digest
    if ($digest -notmatch '^sha256:([0-9a-f]{64})$') { throw 'Unexpected model blob digest.' }
    $hash = $Matches[1]
    $name = 'sha256-' + $hash
    $source = Join-Path (Join-Path $sourceRoot 'blobs') $name
    $destination = Join-Path $destinationBlobs $name
    if (-not (Test-Path -LiteralPath $source -PathType Leaf)) { throw "Missing source blob $name" }
    if (Test-Path -LiteralPath $destination) {
        if ((Get-FileHash -LiteralPath $destination -Algorithm SHA256).Hash -ne $hash) { throw "Existing portable blob has incorrect hash: $name" }
        continue
    }
    $temporary = Join-Path $destinationBlobs ($name + '.partial-' + [guid]::NewGuid().ToString('N'))
    Write-Output "Copying $name ($($layer.size) bytes)..."
    Copy-Item -LiteralPath $source -Destination $temporary
    if ((Get-FileHash -LiteralPath $temporary -Algorithm SHA256).Hash -ne $hash) { throw "Copied blob hash mismatch; retained temporary file: $temporary" }
    Move-Item -LiteralPath $temporary -Destination $destination
}
$targetDirectory = Join-Path $targetRoot 'manifests/registry.ollama.ai/library/gpt-oss'
New-Item -ItemType Directory -Path $targetDirectory -Force | Out-Null
$destinationManifest = Join-Path $targetDirectory '20b'
if (Test-Path -LiteralPath $destinationManifest) {
    if ((Get-FileHash -LiteralPath $destinationManifest).Hash -ne (Get-FileHash -LiteralPath $sourceManifest).Hash) { throw 'A different portable gpt-oss:20b manifest already exists.' }
} else {
    Copy-Item -LiteralPath $sourceManifest -Destination $destinationManifest
}
Write-Output 'Portable judge model copied and verified.'
