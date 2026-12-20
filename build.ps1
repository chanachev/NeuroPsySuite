# Copyright 2026 Alex CHANACHEV
$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $Root

Write-Host "[1/4] Generation de l'icone Windows 11 (res/app.ico)..."
Add-Type -AssemblyName System.Drawing
$bmp = New-Object System.Drawing.Bitmap(32, 32)
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
$g.Clear([System.Drawing.Color]::Transparent)
$rect = New-Object System.Drawing.Rectangle(1, 1, 30, 30)
$brush = New-Object System.Drawing.Drawing2D.LinearGradientBrush(
    $rect,
    [System.Drawing.Color]::FromArgb(255, 15, 118, 110),
    [System.Drawing.Color]::FromArgb(255, 29, 78, 216),
    45.0
)
$g.FillEllipse($brush, $rect)
$pen = New-Object System.Drawing.Pen([System.Drawing.Color]::White, 2.2)
$pts = @(
    (New-Object System.Drawing.Point(6, 17)),
    (New-Object System.Drawing.Point(11, 17)),
    (New-Object System.Drawing.Point(14, 10)),
    (New-Object System.Drawing.Point(18, 23)),
    (New-Object System.Drawing.Point(21, 15)),
    (New-Object System.Drawing.Point(26, 15))
)
$g.DrawLines($pen, $pts)
$g.Dispose()
$msPng = New-Object System.IO.MemoryStream
$bmp.Save($msPng, [System.Drawing.Imaging.ImageFormat]::Png)
$pngBytes = $msPng.ToArray()
$msPng.Dispose()
$bmp.Dispose()

# Wrap PNG in standard Windows ICO container (supported natively since Windows Vista / Win11)
$icoStream = New-Object System.IO.MemoryStream
$bw = New-Object System.IO.BinaryWriter($icoStream)
$bw.Write([UInt16]0)   # Reserved
$bw.Write([UInt16]1)   # Type: Icon
$bw.Write([UInt16]1)   # Count: 1
$bw.Write([Byte]32)    # Width
$bw.Write([Byte]32)    # Height
$bw.Write([Byte]0)     # ColorCount
$bw.Write([Byte]0)     # Reserved
$bw.Write([UInt16]1)   # Planes
$bw.Write([UInt16]32)  # BitCount
$bw.Write([UInt32]$pngBytes.Length)
$bw.Write([UInt32]22)  # Offset
$bw.Write($pngBytes)
$bw.Flush()
[System.IO.File]::WriteAllBytes((Join-Path $Root "res\app.ico"), $icoStream.ToArray())
$bw.Dispose()
$icoStream.Dispose()

Write-Host "[2/4] Integration des ressources Web dans src/embedded_ui.hpp..."
$files = @(
    @{ Path = "web\index.html";      Name = "EMBEDDED_INDEX_HTML" },
    @{ Path = "web\styles.css";      Name = "EMBEDDED_STYLES_CSS" },
    @{ Path = "web\app.js";          Name = "EMBEDDED_APP_JS" },
    @{ Path = "web\tests_part1.js";  Name = "EMBEDDED_TESTS_PART1_JS" },
    @{ Path = "web\tests_part2.js";  Name = "EMBEDDED_TESTS_PART2_JS" }
)

$sb = New-Object System.Text.StringBuilder
[void]$sb.AppendLine("// Copyright 2026 Alex CHANACHEV")
[void]$sb.AppendLine("#pragma once")
[void]$sb.AppendLine("#include <string_view>")
[void]$sb.AppendLine("namespace nps {")

foreach ($f in $files) {
    $bytes = [System.IO.File]::ReadAllBytes((Join-Path $Root $f.Path))
    $arrName = $f.Name + "_DATA"
    [void]$sb.AppendLine("static constexpr unsigned char $arrName[] = {")
    $line = New-Object System.Text.StringBuilder
    for ($i = 0; $i -lt $bytes.Length; $i++) {
        [void]$line.Append($bytes[$i].ToString())
        [void]$line.Append(",")
        if (($i % 24) -eq 23) {
            [void]$sb.AppendLine($line.ToString())
            $line.Clear() | Out-Null
        }
    }
    [void]$line.Append("0")
    [void]$sb.AppendLine($line.ToString())
    [void]$sb.AppendLine("};")
    [void]$sb.AppendLine("static const std::string_view $($f.Name)(reinterpret_cast<const char*>($arrName), $($bytes.Length));")
}
[void]$sb.AppendLine("} // namespace nps")
[System.IO.File]::WriteAllText((Join-Path $Root "src\embedded_ui.hpp"), $sb.ToString(), (New-Object System.Text.UTF8Encoding($false)))

Write-Host "[3/4] Compilation des ressources Windows (windres)..."
& windres "res\app.rc" -O coff -o "res\app.res"
if ($LASTEXITCODE -ne 0) { throw "windres a echoue" }

Write-Host "[4/4] Compilation de NeuroPsySuite.exe (C++20 natif Windows 11, liaison statique)..."
$gppArgs = @(
    "-std=c++20", "-O2", "-Wall", "-Wextra", "-Wno-unused-parameter",
    "-mwindows",
    "-static", "-static-libgcc", "-static-libstdc++",
    "-Isrc",
    "src\main.cpp",
    "src\normative_db.cpp",
    "src\patient_store.cpp",
    "src\local_agent.cpp",
    "src\http_server.cpp",
    "res\app.res",
    "-o", "NeuroPsySuite.exe",
    "-lws2_32", "-lwinhttp", "-lshell32", "-lole32", "-luuid"
)
& g++ @gppArgs
if ($LASTEXITCODE -ne 0) { throw "g++ a echoue" }

$info = Get-Item "NeuroPsySuite.exe"
Write-Host ("SUCCES ! Executable genere : {0} ({1:N0} octets)" -f $info.FullName, $info.Length)
