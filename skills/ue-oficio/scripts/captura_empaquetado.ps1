# Captura la ventana del juego EMPAQUETADO (no el editor): lo que ve el jugador de verdad.
# Uso: pwsh -File captura_empaquetado.ps1 -Exe <ruta\Juego.exe> [-Salida captura.png] [-Tomas 0,15] [-Ancho 1920] [-Alto 1080] [-Extra args]
# -Tomas: segundos desde que aparece la ventana; una PNG por toma (captura-0.png, captura-15.png…). La toma 0 intenta
# pillar la pantalla de carga. Para el modo demo, pon antes la variable de entorno del juego: el proceso hijo la hereda.
# Varios juegos en el mismo PC: la ventana es la del proceso que lanza este script (o un hijo suyo), nunca la elegida por
# título, y se lee con PrintWindow (PW_RENDERFULLCONTENT) aunque otra la tape. Solo si sale negra (algunos Shipping con DX12)
# se graba su zona de pantalla con ffmpeg gdigrab, con la ventana encima de todo.
param([Parameter(Mandatory)][string]$Exe, [string]$Salida = "captura-empaquetado.png", [string]$Tomas = "15",
      [int]$Ancho = 1920, [int]$Alto = 1080, [string[]]$Extra = @(), [int]$Espera = 60)
$ErrorActionPreference = "Stop"
. (Join-Path $PSScriptRoot 'ventana_propia.ps1')
$Exe = (Resolve-Path $Exe).Path
Add-Type -Namespace W -Name U -MemberDefinition '[DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr h, IntPtr a, int x, int y, int cx, int cy, uint f);
[DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
public struct RECT { public int L, T, R, B; } public struct POINT { public int X, Y; }
[DllImport("user32.dll")] public static extern bool GetClientRect(IntPtr h, out RECT r);
[DllImport("user32.dll")] public static extern bool ClientToScreen(IntPtr h, ref POINT p);'
$lanzado = Start-Process $Exe -ArgumentList (@("-windowed", "-ResX=$Ancho", "-ResY=$Alto", "-ForceRes") + $Extra) -PassThru
# La ventana es del proceso lanzado o de un hijo suyo (el lanzador Juego.exe abre Juego-Win64-Shipping.exe)
$reloj = [Diagnostics.Stopwatch]::StartNew(); $p = $null
while (-not $p -and $reloj.Elapsed.TotalSeconds -lt $Espera) {
  Start-Sleep -Milliseconds 200
  $p = Select-VentanaPropia $lanzado.Id @(Get-ProcesosConVentana)
}
if (-not $p) { Write-Error "No apareció la ventana del juego en $Espera s (¿se cerró al arrancar?)" }
$reloj.Restart()
$ventana = [IntPtr][int64]$p.Ventana
"ventana: $($p.Titulo) (pid $($p.Id), lanzado $($lanzado.Id))"
# texto y no [double[]]: con `pwsh -File`, «0,3,10» llega como un solo número (310 s de espera) [probado]
$segundos = @($Tomas -split "[,; ]+" | Where-Object { $_ } | ForEach-Object { [double]$_ })
$base = [IO.Path]::ChangeExtension($Salida, $null).TrimEnd('.')
$encima = $false
foreach ($t in ($segundos | Sort-Object)) {
  $falta = $t - $reloj.Elapsed.TotalSeconds; if ($falta -gt 0) { Start-Sleep -Milliseconds ([int]($falta * 1000)) }
  $png = if ($segundos.Count -eq 1) { $Salida } else { "$base-$t.png" }
  if (Save-VentanaImpresa $ventana $png) { "captura: $((Resolve-Path $png).Path)"; continue }
  # negra: plan B, la zona de pantalla con la ventana encima de todo (SWP_ASYNCWINDOWPOS: sin él se cuelga mientras carga) [probado]
  if (-not $encima) { [W.U]::SetWindowPos($ventana, [IntPtr](-1), 0, 0, 0, 0, 0x4003) | Out-Null; [W.U]::SetForegroundWindow($ventana) | Out-Null; $encima = $true }
  $r = New-Object W.U+RECT; $o = New-Object W.U+POINT
  [W.U]::GetClientRect($ventana, [ref]$r) | Out-Null; [W.U]::ClientToScreen($ventana, [ref]$o) | Out-Null
  ffmpeg -y -loglevel error -f gdigrab -offset_x $o.X -offset_y $o.Y -video_size "$($r.R - $r.R % 2)x$($r.B - $r.B % 2)" -i desktop -frames:v 1 $png
  if (Test-Path $png) { "captura (pantalla): $((Resolve-Path $png).Path)" } else { Write-Warning "ffmpeg no dejó $png" }
}
# solo el árbol que lanzó este script: el mismo juego de otra copia sigue abierto
$arbol = Get-ArbolDeProcesos $lanzado.Id @(Get-ProcesosConVentana)
Get-Process -Id $arbol -ErrorAction SilentlyContinue | Stop-Process -Force
