#Requires -Version 7
<#
  Instala la configuración estándar de Claude Code en este equipo.

  - Fusiona settings/settings.json sobre ~/.claude/settings.json (respalda el actual en settings.json.bak).
  - Copia la status line, el CLAUDE.md global y la configuración de agy a ~/.claude (respalda los que sean distintos).
  - Registra esta carpeta como marketplace "claude-config" e instala sus plugins y los oficiales a nivel de usuario.

  Se puede ejecutar de nuevo para aplicar cambios: es idempotente.
#>
$ErrorActionPreference = 'Stop'

$repo      = $PSScriptRoot
$claudeDir = Join-Path $HOME '.claude'
$destino   = Join-Path $claudeDir 'settings.json'
$base      = Join-Path $repo 'settings/settings.json'

if (-not (Get-Command claude -ErrorAction SilentlyContinue)) {
  throw 'No se encontró el comando claude. Instala Claude Code antes de ejecutar este script.'
}
New-Item -ItemType Directory -Force $claudeDir | Out-Null

# Fusiona objetos: lo de $nuevo gana, las claves que solo existen en $actual se conservan
function Merge-Config($actual, $nuevo) {
  foreach ($clave in $nuevo.Keys) {
    if ($actual.ContainsKey($clave) -and $actual[$clave] -is [hashtable] -and $nuevo[$clave] -is [hashtable]) {
      Merge-Config $actual[$clave] $nuevo[$clave] | Out-Null
    } else {
      $actual[$clave] = $nuevo[$clave]
    }
  }
  return $actual
}

$config = @{}
if (Test-Path $destino) {
  Copy-Item $destino "$destino.bak" -Force
  $config = Get-Content $destino -Raw | ConvertFrom-Json -AsHashtable
  if ($null -eq $config) { $config = @{} }
}
$config = Merge-Config $config (Get-Content $base -Raw | ConvertFrom-Json -AsHashtable)
$config | ConvertTo-Json -Depth 20 | Set-Content $destino -Encoding utf8NoBOM
Write-Host "Configuración fusionada en $destino"

Copy-Item (Join-Path $repo 'settings/statusline-usage.mjs') $claudeDir -Force
Write-Host 'Status line copiada.'

function Copy-ConRespaldo($origen, $destino) {
  if ((Test-Path $destino) -and ((Get-FileHash $destino).Hash -ne (Get-FileHash $origen).Hash)) {
    Copy-Item $destino "$destino.bak" -Force
    Write-Host "Respaldado $destino en $destino.bak"
  }
  Copy-Item $origen $destino -Force
}

New-Item -ItemType Directory -Force (Join-Path $claudeDir 'agy') | Out-Null
Copy-ConRespaldo (Join-Path $repo 'settings/CLAUDE.md') (Join-Path $claudeDir 'CLAUDE.md')
Copy-ConRespaldo (Join-Path $repo 'settings/agy/gemini-settings.json') (Join-Path $claudeDir 'agy/gemini-settings.json')
Write-Host 'CLAUDE.md global y configuración de agy copiados.'

$marketplaces = claude plugin marketplace list 2>$null | Out-String
if ($marketplaces -match 'claude-config') {
  claude plugin marketplace update claude-config
} else {
  claude plugin marketplace add $repo
}

if ($marketplaces -notmatch 'claude-plugins-official') {
  claude plugin marketplace add anthropics/claude-plugins-official
}

$opcionales = @('obsidian-guard', 'db-guard')
$plugins = @((Get-Content (Join-Path $repo '.claude-plugin/marketplace.json') -Raw | ConvertFrom-Json).plugins.name |
  Where-Object { $_ -notin $opcionales } | ForEach-Object { "$_@claude-config" })
$plugins += 'postman@claude-plugins-official', 'frontend-design@claude-plugins-official'
if ($IsMacOS) { $plugins += 'swift-lsp@claude-plugins-official' }
foreach ($plugin in $plugins) {
  claude plugin install $plugin --scope user
}
Write-Host "Listo. Abre una sesión nueva de Claude Code para cargar: $($plugins -join ', ')"
