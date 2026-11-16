# Alta en el equipo de Nomos (Windows; en Mac y Linux, unirse.sh). Se ejecuta desde el clon del juego:
#   ./Tools/Nomos/scripts/unirse.ps1 -Nombre 'Ana' -Frente 'UI'
# Comprueba lo necesario, acepta la invitación al repo, trae Git LFS, se une al equipo con tu usuario de GitHub, enciende
# la sincronización con GitHub y arranca Nomos. No instala nada: si falta algo, dice qué y para. Repetirlo no pisa nada.
param([string]$Nombre = '', [string]$Frente = '')

# con la salida redirigida (otro programa la lee), en UTF-8 y no en la página de códigos de la consola
if ([Console]::IsOutputRedirected) { [Console]::OutputEncoding = [Text.Encoding]::UTF8 }
if (-not $Nombre.Trim() -or -not $Frente.Trim()) { Write-Host "Uso: unirse.ps1 -Nombre NOMBRE -Frente FRENTE"; exit 2 }
$raiz = (Resolve-Path (Join-Path $PSScriptRoot '..\..\..')).Path
Set-Location $raiz
$nomosCmd = Join-Path $raiz 'nomos.cmd'
function Nomos { & $nomosCmd @args }
function Tiene([string]$orden) { [bool](Get-Command $orden -ErrorAction SilentlyContinue) }

$falta = @()
if (-not (Tiene 'git')) { $falta += 'instala Git: https://git-scm.com/downloads' }
else {
  & git lfs version *> $null
  if ($LASTEXITCODE -ne 0) { $falta += 'instala Git LFS: https://git-lfs.com (y después: git lfs install)' }
}
$nodeOk = $false
if (Tiene 'node') {
  $version = "$(& node --version 2>$null)".Trim()
  $mayor = 0
  if ($version -match '^v?(\d+)') { $mayor = [int]$Matches[1] }
  if ($mayor -ge 25) { $nodeOk = $true } else { $falta += "instala Node 25 o más reciente (tienes $version): https://nodejs.org" }
} else { $falta += 'instala Node 25 o más reciente: https://nodejs.org' }
if (-not (Tiene 'gh')) { $falta += 'instala GitHub CLI: https://cli.github.com (y después: gh auth login)' }
else {
  & gh auth status *> $null
  if ($LASTEXITCODE -ne 0) { $falta += 'inicia sesión en GitHub: gh auth login' }
}
# lo demás (Claude Code, Unreal) lo dice `nomos doctor`; necesita Node
if ($nodeOk) {
  $seccion = $false
  foreach ($linea in @(Nomos doctor --data .nomos 2>&1 | ForEach-Object { "$_" })) {
    if ($linea -like 'Necesario*') { $seccion = $true; continue }
    if (-not $linea.Trim()) { $seccion = $false; continue }
    if (-not $seccion -or $linea -notmatch 'ausente') { continue }
    if ($linea -like 'Claude Code*') { $falta += 'instala Claude Code: https://claude.com/claude-code' }
    elseif ($linea -like 'Unreal*') { $falta += 'instala el Unreal Engine que pide el juego (Epic Games Launcher): https://www.unrealengine.com/download' }
    elseif ($linea -notlike 'Git*' -and $linea -notlike 'Node*') { $falta += "falta $(($linea -split '  ')[0]): mira nomos doctor" }
  }
}
if ($falta.Count) {
  Write-Host 'Falta lo necesario para unirte:'
  foreach ($f in $falta) { Write-Host "  - $f" }
  Write-Host 'Cuando lo tengas, vuelve a ejecutar este mismo script.'
  exit 1
}

$usuario = "$(& gh api user --jq .login)".Trim()
if ($LASTEXITCODE -ne 0 -or -not $usuario) { Write-Host 'No pude leer tu usuario de GitHub (gh api user)'; exit 1 }
$repo = "$(& gh repo view --json nameWithOwner --jq .nameWithOwner)".Trim()
if ($LASTEXITCODE -ne 0 -or -not $repo) { Write-Host 'Este clon no apunta a un repo de GitHub'; exit 1 }
# la invitación pendiente a este repo, si la hay
foreach ($fila in @(& gh api user/repository_invitations --jq '.[] | [.id, .repository.full_name] | @tsv' 2>$null)) {
  $id, $nombreRepo = "$fila".Trim() -split "`t"
  if (-not $id -or $nombreRepo -ne $repo) { continue }
  & gh api -X PATCH "user/repository_invitations/$id" *> $null
  if ($LASTEXITCODE -eq 0) { Write-Host "Invitación a $repo aceptada" }
}
& git lfs pull
if ($LASTEXITCODE -ne 0) { Write-Host 'Aviso: git lfs pull falló; reinténtalo luego con: git lfs pull' }

# si ya estabas en el equipo, se conservan tu nombre y tu frente
function Estado { try { "$(Nomos team status --data .nomos 2>$null)" | ConvertFrom-Json } catch { $null } }
$antes = Estado
if ($antes -and $antes.me -and $antes.me.name -and $antes.me.frente) {
  $Nombre = $antes.me.name; $Frente = $antes.me.frente
  Write-Host "Ya estabas en el equipo como $Nombre ($Frente); lo dejo así."
}
Nomos team init --name $Nombre --frente $Frente --github $usuario --data .nomos | Out-Null
if ($LASTEXITCODE -ne 0) { exit 1 }
Nomos team github on --data .nomos | Out-Null
if ($LASTEXITCODE -ne 0) { exit 1 }
$arranque = @(Nomos start --data .nomos)
if ($LASTEXITCODE -ne 0) { $arranque | ForEach-Object { Write-Host $_ }; exit 1 }
$url = ($arranque | Where-Object { "$_" -like 'URL *' } | Select-Object -First 1) -replace '^URL ', ''
$despues = Estado
$otros = if ($despues -and $despues.peers) { ($despues.peers | ForEach-Object { "$($_.name) ($($_.frente))" }) -join ', ' } else { '' }

Write-Host "En el equipo contigo: $(if ($otros) { $otros } else { 'nadie más todavía' })"
Write-Host "Panel: $url"
Write-Host 'Ya puedes pedir tu primera tarea'
