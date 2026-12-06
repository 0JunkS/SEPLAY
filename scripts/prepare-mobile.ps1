$ErrorActionPreference = "Stop"

$projectRoot = Split-Path -Parent $PSScriptRoot
$webDir = Join-Path $projectRoot "www"

if (Test-Path -LiteralPath $webDir) {
  Remove-Item -LiteralPath $webDir -Recurse -Force
}

New-Item -ItemType Directory -Path $webDir -Force | Out-Null
Copy-Item -LiteralPath (Join-Path $projectRoot "index.html") -Destination $webDir -Force
Copy-Item -LiteralPath (Join-Path $projectRoot "css") -Destination $webDir -Recurse -Force
Copy-Item -LiteralPath (Join-Path $projectRoot "js") -Destination $webDir -Recurse -Force
Copy-Item -LiteralPath (Join-Path $projectRoot "assets") -Destination $webDir -Recurse -Force

Write-Host "Prepared mobile web assets in $webDir"
