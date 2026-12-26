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
$wpf = Join-Path $framework "WPF"
$output = Join-Path $PSScriptRoot "VectoraAgenda.exe"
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
    (Join-Path $PSScriptRoot "Program.cs"),
    (Join-Path $PSScriptRoot "WidgetWindow.cs"),
    (Join-Path $PSScriptRoot "WidgetLayout.cs"),
    (Join-Path $PSScriptRoot "WidgetScale.cs"),
    (Join-Path $PSScriptRoot "TodayTasksView.cs"),
    (Join-Path $PSScriptRoot "LegacyTasksMigration.cs")
)
& $compiler @arguments
if ($LASTEXITCODE -ne 0) { throw "La compilation de Vectora Agenda a échoué." }
Write-Host "Application créée : $output"
