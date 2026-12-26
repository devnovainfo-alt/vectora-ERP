$ErrorActionPreference = "Stop"
$root = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$framework = Join-Path $env:WINDIR "Microsoft.NET\Framework64\v4.0.30319"
if (-not (Test-Path (Join-Path $framework "csc.exe"))) {
    $framework = Join-Path $env:WINDIR "Microsoft.NET\Framework\v4.0.30319"
}
$compiler = Join-Path $framework "csc.exe"
if (-not (Test-Path $compiler)) {
    throw "Le compilateur .NET Framework 4.x de Windows est introuvable."
}

& (Join-Path $root "desktop\windows\build.ps1")
& (Join-Path $root "desktop\tasks\build.ps1")

$temp = Join-Path ([IO.Path]::GetTempPath()) ("vectora-erp-build-" + [Guid]::NewGuid().ToString("N"))
New-Item -ItemType Directory -Path $temp | Out-Null
try {
    $vendor = Join-Path $PSScriptRoot "vendor"
    $resources = [ordered]@{
        "Microsoft.Web.WebView2.Core.dll" = Join-Path $vendor "Microsoft.Web.WebView2.Core.dll"
        "Microsoft.Web.WebView2.Wpf.dll" = Join-Path $vendor "Microsoft.Web.WebView2.Wpf.dll"
        "win-x64/WebView2Loader.dll" = Join-Path $vendor "win-x64\WebView2Loader.dll"
        "win-x86/WebView2Loader.dll" = Join-Path $vendor "win-x86\WebView2Loader.dll"
        "win-arm64/WebView2Loader.dll" = Join-Path $vendor "win-arm64\WebView2Loader.dll"
        "VectoraAgenda.exe" = Join-Path $root "desktop\windows\VectoraAgenda.exe"
        "VectoraTasks.exe" = Join-Path $root "desktop\tasks\VectoraTasks.exe"
        "LICENSE.txt" = Join-Path $vendor "LICENSE.txt"
        "NOTICE.txt" = Join-Path $vendor "NOTICE.txt"
    }

    $wpf = Join-Path $framework "WPF"
    $output = Join-Path $PSScriptRoot "VectoraERP.exe"
    $arguments = @(
        "/nologo",
        "/target:winexe",
        "/platform:anycpu",
        "/optimize+",
        "/codepage:65001",
        "/out:$output",
        "/win32icon:$(Join-Path $root 'public\favicon.ico')",
        "/reference:System.dll",
        "/reference:System.Core.dll",
        "/reference:System.Drawing.dll",
        "/reference:System.Windows.Forms.dll",
        "/reference:System.Security.dll",
        "/reference:System.Web.Extensions.dll",
        "/reference:System.Xaml.dll",
        "/reference:$(Join-Path $wpf 'WindowsBase.dll')",
        "/reference:$(Join-Path $wpf 'PresentationCore.dll')",
        "/reference:$(Join-Path $wpf 'PresentationFramework.dll')",
        "/reference:$(Join-Path $vendor 'Microsoft.Web.WebView2.Core.dll')",
        "/reference:$(Join-Path $vendor 'Microsoft.Web.WebView2.Wpf.dll')",
        (Join-Path $PSScriptRoot "Program.cs"),
        (Join-Path $PSScriptRoot "MainWindow.cs")
    )

    $index = 0
    foreach ($name in $resources.Keys) {
        $compressed = Join-Path $temp ("resource-" + $index + ".gz")
        $index++
        $inputStream = [IO.File]::OpenRead($resources[$name])
        try {
            $outputStream = [IO.File]::Create($compressed)
            try {
                $gzip = New-Object IO.Compression.GZipStream($outputStream, [IO.Compression.CompressionMode]::Compress)
                try { $inputStream.CopyTo($gzip) }
                finally { $gzip.Dispose() }
            }
            finally { $outputStream.Dispose() }
        }
        finally { $inputStream.Dispose() }
        $arguments += "/resource:$compressed,$name"
    }

    & $compiler @arguments
    if ($LASTEXITCODE -ne 0) { throw "La compilation de Vectora ERP a échoué." }
    Write-Host "Application créée : $output"
}
finally {
    Remove-Item -LiteralPath $temp -Recurse -Force -ErrorAction SilentlyContinue
}
