$ErrorActionPreference = "Stop"
$mobile = $PSScriptRoot
$android = Join-Path $mobile "android"

$configPath = Join-Path $android "app\src\main\assets\capacitor.config.json"
if (-not (Test-Path $configPath)) {
    throw "Configuration Android introuvable. Lancez npx cap sync android dans le dossier mobile."
}
$config = Get-Content $configPath -Raw | ConvertFrom-Json
if (-not $config.server.url -or -not $config.server.url.StartsWith("https://") -or $config.server.cleartext) {
    throw "L'APK distribué doit utiliser une adresse HTTPS. Lancez npx cap sync android avec l'adresse de production."
}

$sdk = $env:ANDROID_HOME
if (-not $sdk) { $sdk = $env:ANDROID_SDK_ROOT }
if (-not $sdk) { $sdk = Join-Path $env:LOCALAPPDATA "Android\Sdk" }
$tools = Get-ChildItem (Join-Path $sdk "build-tools") -Directory |
    Sort-Object { [version]($_.Name -replace '[^0-9.].*$', '') } -Descending |
    Select-Object -First 1
if (-not $tools) { throw "Outils de compilation Android introuvables." }

$keystore = $env:VECTORA_ANDROID_KEYSTORE
$alias = $env:VECTORA_ANDROID_KEY_ALIAS
if ($keystore) {
    if (-not $alias -or -not $env:VECTORA_ANDROID_KEYSTORE_PASSWORD) {
        throw "Définissez VECTORA_ANDROID_KEY_ALIAS et VECTORA_ANDROID_KEYSTORE_PASSWORD."
    }
} else {
    # Preserve compatibility with the Android APKs previously distributed for direct installation.
    $keystore = Join-Path $env:USERPROFILE ".android\debug.keystore"
    $alias = "androiddebugkey"
    if (-not (Test-Path $keystore)) { throw "Clé de signature Android introuvable : $keystore" }
}

Push-Location $android
try {
    & .\gradlew.bat :app:assembleRelease --console=plain
    if ($LASTEXITCODE -ne 0) { throw "La compilation Android a échoué." }
} finally {
    Pop-Location
}

$temp = Join-Path ([IO.Path]::GetTempPath()) ("vectora-android-" + [Guid]::NewGuid().ToString("N"))
New-Item -ItemType Directory -Path $temp | Out-Null
try {
    $inputApk = Join-Path $android "app\build\outputs\apk\release\app-release-unsigned.apk"
    $aligned = Join-Path $temp "aligned.apk"
    $signed = Join-Path $temp "Vectora-ERP.apk"
    & (Join-Path $tools.FullName "zipalign.exe") -f 4 $inputApk $aligned
    if ($LASTEXITCODE -ne 0) { throw "L'alignement de l'APK a échoué." }

    $password = "pass:android"
    if ($env:VECTORA_ANDROID_KEYSTORE) { $password = "env:VECTORA_ANDROID_KEYSTORE_PASSWORD" }
    $signer = Join-Path $tools.FullName "apksigner.bat"
    & $signer sign --ks $keystore --ks-key-alias $alias --ks-pass $password --out $signed $aligned
    if ($LASTEXITCODE -ne 0) { throw "La signature de l'APK a échoué." }
    & $signer verify $signed
    if ($LASTEXITCODE -ne 0) { throw "La vérification de la signature de l'APK a échoué." }

    $output = Join-Path $mobile "releases"
    New-Item -ItemType Directory -Force -Path $output | Out-Null
    Copy-Item $signed (Join-Path $output "Vectora-ERP.apk") -Force
    Write-Host "APK créé : $(Join-Path $output 'Vectora-ERP.apk')"
} finally {
    Remove-Item -LiteralPath $temp -Recurse -Force -ErrorAction SilentlyContinue
}
