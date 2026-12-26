# Compile et signe l'APK SUNU MATCH Caméra (Tecno KL4 / Android 7-15) sans Gradle.
param(
  [string]$OutApk = "C:\Users\momoj\OneDrive\Desktop\SUNU MATCH\SUNU-MATCH-Camera-alpha.apk"
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$sdk = Join-Path $env:LOCALAPPDATA "Android\Sdk"
$bt = Join-Path $sdk "build-tools\36.0.0"
$androidJar = Join-Path $sdk "platforms\android-36.1\android.jar"
$jbr = "C:\Program Files\Android\Android Studio\jbr\bin"

$env:JAVA_HOME = "C:\Program Files\Android\Android Studio\jbr"
$env:PATH = "$jbr;$env:PATH"

$build = Join-Path $root "build"
$resFlat = Join-Path $build "res-flat"
$gen = Join-Path $build "gen"
$classes = Join-Path $build "classes"
$dex = Join-Path $build "dex"
$keystoreDir = Join-Path $root "keystore"
$keystore = Join-Path $keystoreDir "sunu-camera-alpha.jks"

Remove-Item -Recurse -Force $build -ErrorAction SilentlyContinue
New-Item -ItemType Directory -Force -Path $resFlat, $gen, $classes, $dex, $keystoreDir | Out-Null

if (-not (Test-Path $keystore)) {
  & "$jbr\keytool.exe" -genkeypair -v `
    -keystore $keystore `
    -alias sunucamera `
    -keyalg RSA -keysize 2048 -validity 3650 `
    -storepass sunumatch2026 -keypass sunumatch2026 `
    -dname "CN=SUNU MATCH Camera, OU=eAfrica Vision, O=SUNU MATCH, L=Dakar, C=SN"
  if ($LASTEXITCODE -ne 0) { throw "keytool failed" }
}

Write-Host "[1/5] aapt2 compile..."
& "$bt\aapt2.exe" compile --dir (Join-Path $root "res") -o (Join-Path $resFlat "res.zip")
if ($LASTEXITCODE -ne 0) { throw "aapt2 compile failed" }

Write-Host "[2/5] aapt2 link..."
$unsignedRaw = Join-Path $build "app-unaligned.apk"
& "$bt\aapt2.exe" link `
  -o $unsignedRaw `
  -I $androidJar `
  --manifest (Join-Path $root "AndroidManifest.xml") `
  --java $gen `
  (Join-Path $resFlat "res.zip")
if ($LASTEXITCODE -ne 0) { throw "aapt2 link failed" }

Write-Host "[3/5] javac..."
$javaFiles = @(
  (Join-Path $gen "sn\sunumatch\camera\R.java"),
  (Join-Path $root "src\sn\sunumatch\camera\CameraKeepAliveService.java"),
  (Join-Path $root "src\sn\sunumatch\camera\MainActivity.java")
)
& "$jbr\javac.exe" --release 11 -classpath $androidJar -d $classes $javaFiles
if ($LASTEXITCODE -ne 0) { throw "javac failed" }

Write-Host "[4/5] d8 + packaging..."
$classFiles = Get-ChildItem -Recurse -Path $classes -Filter *.class | ForEach-Object { $_.FullName }
& "$bt\d8.bat" --min-api 24 --lib $androidJar --output $dex $classFiles
if ($LASTEXITCODE -ne 0) { throw "d8 failed" }

# Injecte classes.dex dans l'APK via jar/zip
Push-Location $dex
& "$jbr\jar.exe" uf $unsignedRaw classes.dex
Pop-Location
if ($LASTEXITCODE -ne 0) { throw "jar uf classes.dex failed" }

Write-Host "[5/5] zipalign + apksigner..."
$aligned = Join-Path $build "app-aligned.apk"
& "$bt\zipalign.exe" -f -p 4 $unsignedRaw $aligned
if ($LASTEXITCODE -ne 0) { throw "zipalign failed" }

$signedLocal = Join-Path $build "SUNU-MATCH-Camera-alpha.apk"
& "$bt\apksigner.bat" sign `
  --ks $keystore `
  --ks-key-alias sunucamera `
  --ks-pass pass:sunumatch2026 `
  --key-pass pass:sunumatch2026 `
  --out $signedLocal `
  $aligned
if ($LASTEXITCODE -ne 0) { throw "apksigner sign failed" }

& "$bt\apksigner.bat" verify --verbose $signedLocal
if ($LASTEXITCODE -ne 0) { throw "apksigner verify failed" }

$outDir = Split-Path -Parent $OutApk
if ($outDir -and -not (Test-Path $outDir)) { New-Item -ItemType Directory -Force -Path $outDir | Out-Null }
Copy-Item -Force $signedLocal $OutApk
Write-Host "APK PRÊT ET VÉRIFIÉ : $OutApk"
Get-Item $OutApk | Select-Object FullName, Length, LastWriteTime
