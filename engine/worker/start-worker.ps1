# Keeps the RUSHES worker running on the Dell: whenever it stops, it starts again 10 s later.
#
#   cd C:\Users\konra\rushes-engine
#   powershell -ExecutionPolicy Bypass -File worker\start-worker.ps1
#
# Ctrl+C stops it: every job being made goes back in the queue first. A second Ctrl+C stops at once.
if (-not $env:RUSHES_VENC) { $env:RUSHES_VENC = 'h264_nvenc' }  # GPU encoding on the Dell
while ($true) {
  node "$PSScriptRoot\worker.mjs"
  Write-Host "worker stopped (exit $LASTEXITCODE), starting again in 10 s"
  Start-Sleep -Seconds 10
}
