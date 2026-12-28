#Requires -Version 5.1

$ErrorActionPreference = 'Stop'
$shell = New-Object -ComObject WScript.Shell
$root = Split-Path -Parent $PSScriptRoot
$electron = Join-Path $root 'node_modules\electron\dist\electron.exe'

$window = Get-Process -Name electron -ErrorAction SilentlyContinue |
   Where-Object { $_.MainWindowHandle -ne 0 -and $_.Path -eq $electron } |
   Select-Object -First 1
if ($window) {
   [void]$shell.AppActivate($window.Id)
   return
}

$created = $false
$instance = [System.Threading.Mutex]::new($true, 'Local\Blocksmith.Desktop.Development', [ref]$created)
try {
   if (-not $created) { return }
   Push-Location -LiteralPath $root
   try {
      npm.cmd run dev:desktop
      if ($LASTEXITCODE -ne 0) { throw 'Startup failed' }
   } finally {
      Pop-Location
   }
} catch {
   [void]$shell.Popup(
      "No se pudo iniciar Blocksmith. Ejecuta npm run dev:desktop en $root para ver el error.",
      0, 'Blocksmith - Desarrollo', 16
   )
   exit 1
} finally {
   if ($created) { $instance.ReleaseMutex() }
   $instance.Dispose()
}
