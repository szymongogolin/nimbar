# Draws build/icon.png (256x256): dark rounded tile with a glowing dock bar. electron-builder turns it into .ico.
Add-Type -AssemblyName System.Drawing
$s = 256
$bmp = New-Object System.Drawing.Bitmap $s, $s
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.SmoothingMode = 'AntiAlias'
function New-RoundRect($x, $y, $w, $h, $r) {
  $p = New-Object System.Drawing.Drawing2D.GraphicsPath
  $p.AddArc($x, $y, $r * 2, $r * 2, 180, 90); $p.AddArc($x + $w - $r * 2, $y, $r * 2, $r * 2, 270, 90)
  $p.AddArc($x + $w - $r * 2, $y + $h - $r * 2, $r * 2, $r * 2, 0, 90); $p.AddArc($x, $y + $h - $r * 2, $r * 2, $r * 2, 90, 90)
  $p.CloseFigure(); $p
}
$bg = New-Object System.Drawing.Drawing2D.LinearGradientBrush (New-Object System.Drawing.Point 0, 0), (New-Object System.Drawing.Point 0, $s), ([System.Drawing.Color]::FromArgb(255, 32, 36, 52)), ([System.Drawing.Color]::FromArgb(255, 10, 11, 16))
$g.FillPath($bg, (New-RoundRect 8 8 240 240 56))
$bar = New-Object System.Drawing.Drawing2D.LinearGradientBrush (New-Object System.Drawing.Point 40, 0), (New-Object System.Drawing.Point 216, 0), ([System.Drawing.Color]::FromArgb(255, 120, 170, 255)), ([System.Drawing.Color]::FromArgb(255, 190, 130, 255))
$g.FillPath($bar, (New-RoundRect 40 164 176 40 20))
$dot = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(230, 255, 255, 255))
foreach ($x in 62, 112, 162) { $g.FillEllipse($dot, $x, 172, 24, 24) }
$cloud = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(255, 235, 240, 255))
$g.FillEllipse($cloud, 70, 78, 60, 60); $g.FillEllipse($cloud, 108, 58, 80, 80); $g.FillPath($cloud, (New-RoundRect 70 100 118 38 19))
New-Item -ItemType Directory -Force (Join-Path $PSScriptRoot '..\build') | Out-Null
$bmp.Save((Join-Path $PSScriptRoot '..\build\icon.png'), [System.Drawing.Imaging.ImageFormat]::Png)
$g.Dispose(); $bmp.Dispose()
