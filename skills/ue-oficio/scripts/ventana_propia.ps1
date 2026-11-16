# Capturas que no pisan a nadie (varios workers y varios juegos en el mismo PC). Se carga con: . (Join-Path $PSScriptRoot 'ventana_propia.ps1')
# - La ventana se elige por el pid del proceso que lanzó el script (y sus hijos: Juego.exe abre Juego-Win64-Shipping.exe), nunca por título.
# - Se lee con PrintWindow(hwnd, hdc, 3) (PW_RENDERFULLCONTENT): sale el juego aunque otra ventana lo tape. CopyFromScreen y gdigrab
#   copian lo que haya delante en la pantalla (el escritorio de quien trabaja u otro juego).
# - Las capturas van a docs/capturas/<tarea>/ y solo se borra dentro de esa carpeta.

function Get-ArbolDeProcesos([int]$Raiz, [object[]]$Procesos) {
  # $Procesos: objetos con Id y ParentId; devuelve $Raiz y todos sus descendientes
  $ids = [System.Collections.Generic.List[int]]::new(); $ids.Add($Raiz)
  for ($i = 0; $i -lt $ids.Count; $i++) {
    foreach ($p in $Procesos) { if ([int]$p.ParentId -eq $ids[$i] -and -not $ids.Contains([int]$p.Id)) { $ids.Add([int]$p.Id) } }
  }
  , $ids.ToArray()
}

function Select-VentanaPropia([int]$Raiz, [object[]]$Procesos) {
  # la primera ventana (handle distinto de 0) del árbol de $Raiz; otra copia del mismo juego tiene el mismo título
  $arbol = Get-ArbolDeProcesos $Raiz $Procesos
  $Procesos | Where-Object { $arbol -contains [int]$_.Id -and $_.Ventana -and [int64]$_.Ventana -ne 0 } | Select-Object -First 1
}

function Get-ProcesosConVentana {
  $padres = @{}
  Get-CimInstance Win32_Process | ForEach-Object { $padres[[int]$_.ProcessId] = [int]$_.ParentProcessId }
  Get-Process | ForEach-Object { [pscustomobject]@{ Id = $_.Id; ParentId = $padres[$_.Id]; Ventana = [int64]$_.MainWindowHandle; Titulo = $_.MainWindowTitle } }
}

function Get-CarpetaCapturas([string]$Raiz, [string]$Tarea) {
  # docs/capturas/<tarea>; sin tarea, docs/capturas/demo. Nunca docs/capturas entera.
  $nombre = if ($Tarea) { $Tarea } else { 'demo' }
  if ($nombre -notmatch '^[A-Za-z0-9._-]+$' -or $nombre -match '^\.+$') { throw "Id de tarea no válido como carpeta: $nombre" }
  Join-Path (Join-Path (Join-Path $Raiz 'docs') 'capturas') $nombre
}

function Clear-CapturasPropias([string]$Carpeta, [string]$Raiz) {
  # borra solo .png y .json de la carpeta propia, y solo si cuelga de docs/capturas/<algo>
  $sep = [IO.Path]::DirectorySeparatorChar
  $base = [IO.Path]::GetFullPath((Join-Path (Join-Path $Raiz 'docs') 'capturas')).TrimEnd('\', '/') + $sep
  $propia = [IO.Path]::GetFullPath($Carpeta).TrimEnd('\', '/')
  if (-not $propia.StartsWith($base, [StringComparison]::OrdinalIgnoreCase) -or $propia.Length -le $base.Length) {
    throw "No se borra nada fuera de docs/capturas/<tarea>: $Carpeta"
  }
  Get-ChildItem -LiteralPath $propia -File -ErrorAction SilentlyContinue | Where-Object { $_.Extension -in '.png', '.json' } | Remove-Item -Force
}

function Save-VentanaImpresa([IntPtr]$Ventana, [string]$Salida) {
  # PrintWindow con PW_RENDERFULLCONTENT; la imagen de DirectX queda en la esquina (0,0) de la ventana. $false si sale negra.
  if (-not ('NomosVentana.U' -as [type])) {
    Add-Type -Namespace NomosVentana -Name U -MemberDefinition '[DllImport("user32.dll")] public static extern bool PrintWindow(IntPtr h, IntPtr dc, uint f);
public struct RECT { public int L, T, R, B; }
[DllImport("user32.dll")] public static extern bool GetClientRect(IntPtr h, out RECT r);'
  }
  Add-Type -AssemblyName System.Drawing
  $r = New-Object NomosVentana.U+RECT
  [NomosVentana.U]::GetClientRect($Ventana, [ref]$r) | Out-Null
  $ancho = $r.R - $r.L; $alto = $r.B - $r.T
  if ($ancho -le 0 -or $alto -le 0) { return $false }
  $bmp = New-Object System.Drawing.Bitmap $ancho, $alto
  $g = [System.Drawing.Graphics]::FromImage($bmp); $dc = $g.GetHdc()
  try { [NomosVentana.U]::PrintWindow($Ventana, $dc, 3) | Out-Null } finally { $g.ReleaseHdc($dc); $g.Dispose() }
  $negra = $true
  for ($x = 0; $x -lt 8 -and $negra; $x++) { for ($y = 0; $y -lt 8 -and $negra; $y++) {
    $c = $bmp.GetPixel([int](($x + 0.5) * $ancho / 8), [int](($y + 0.5) * $alto / 8)); if ($c.R + $c.G + $c.B -gt 24) { $negra = $false } } }
  if (-not $negra) { New-Item -ItemType Directory -Force (Split-Path -Parent ([IO.Path]::GetFullPath($Salida))) | Out-Null; $bmp.Save($Salida, [System.Drawing.Imaging.ImageFormat]::Png) }
  $bmp.Dispose()
  -not $negra
}
