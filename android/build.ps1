param(
    [string]$OutName = 'Girlune-v0.2.2.apk',
    [string]$Toolchain = $env:ANDROID_TOOLCHAIN,
    [string]$Jdk = $env:JAVA_HOME,
    [string]$Keystore = $env:GIRLUNE_KEYSTORE,
    [string]$Alias = $(if ($env:GIRLUNE_KEY_ALIAS) { $env:GIRLUNE_KEY_ALIAS } else { 'girlune' }),
    [string]$StorePass = $env:GIRLUNE_STOREPASS
)

$ErrorActionPreference = 'Stop'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$projectRoot = Split-Path -Parent $here

# Defaults for this machine's portable toolchain (override with parameters / env vars).
if (-not $Toolchain) { $Toolchain = 'C:\Users\maomao\dsh\android-toolchain' }
if (-not $Jdk) { $Jdk = Join-Path $Toolchain 'jdk\jdk-17.0.2' }
$BT = Join-Path $Toolchain 'sdk\build-tools\android-14'
$ANDROID_JAR = Join-Path $Toolchain 'sdk\platforms\android-34\android.jar'
if (-not (Test-Path -LiteralPath (Join-Path $Jdk 'bin\javac.exe'))) { throw "JDK not found: $Jdk" }
if (-not (Test-Path -LiteralPath $ANDROID_JAR)) { throw "android.jar not found: $ANDROID_JAR" }
if (-not $Keystore) { throw 'Pass -Keystore or set GIRLUNE_KEYSTORE (do not commit the keystore or password).' }
if (-not $StorePass) { throw 'Pass -StorePass or set GIRLUNE_STOREPASS.' }
if (-not (Test-Path -LiteralPath $Keystore)) { throw "Keystore not found: $Keystore" }

$APP = $here
$BUILD = Join-Path $APP 'build'
if (Test-Path -LiteralPath $BUILD) { Remove-Item -LiteralPath $BUILD -Recurse -Force }
New-Item -ItemType Directory -Force -Path (Join-Path $BUILD 'gen'), (Join-Path $BUILD 'classes'), (Join-Path $BUILD 'dex') | Out-Null

$env:JAVA_HOME = $Jdk
$env:Path = "$($Jdk)\bin;$BT;$env:Path"

Write-Host '== 1/7 compile resources ==' -ForegroundColor Cyan
& "$BT\aapt2.exe" compile --dir "$APP\res" -o "$BUILD\res.zip"
if ($LASTEXITCODE -ne 0) { throw 'aapt2 compile failed' }

Write-Host '== 2/7 link APK resources ==' -ForegroundColor Cyan
& "$BT\aapt2.exe" link `
    -o "$BUILD\app-unsigned.apk" `
    -I $ANDROID_JAR `
    --manifest "$APP\AndroidManifest.xml" `
    -A "$APP\assets" `
    --java "$BUILD\gen" `
    --min-sdk-version 24 `
    --target-sdk-version 34 `
    --version-code 5 `
    --version-name '0.2.2' `
    --auto-add-overlay `
    "$BUILD\res.zip"
if ($LASTEXITCODE -ne 0) { throw 'aapt2 link failed' }

Write-Host '== 3/7 compile Java ==' -ForegroundColor Cyan
$javaSources = @()
$javaSources += @(Get-ChildItem "$BUILD\gen" -Recurse -Filter *.java -ErrorAction SilentlyContinue | ForEach-Object { $_.FullName })
$javaSources += @(Get-ChildItem "$APP\java" -Recurse -Filter *.java | ForEach-Object { $_.FullName })
& "$Jdk\bin\javac.exe" -encoding UTF-8 -source 8 -target 8 -nowarn -bootclasspath $ANDROID_JAR -classpath $ANDROID_JAR -d "$BUILD\classes" $javaSources
if ($LASTEXITCODE -ne 0) { throw 'javac failed' }

Write-Host '== 4/7 dex with d8 ==' -ForegroundColor Cyan
& "$Jdk\bin\jar.exe" cf "$BUILD\classes.jar" -C "$BUILD\classes" .
if ($LASTEXITCODE -ne 0) { throw 'jar failed' }
& "$BT\d8.bat" --lib $ANDROID_JAR --min-api 24 --release --output "$BUILD\dex" "$BUILD\classes.jar"
if ($LASTEXITCODE -ne 0) { throw 'd8 failed' }
$dexFiles = @(Get-ChildItem -LiteralPath "$BUILD\dex" -Filter '*.dex')
if ($dexFiles.Count -eq 0) { throw 'no dex generated' }

Write-Host '== 5/7 add dex + zipalign ==' -ForegroundColor Cyan
Add-Type -AssemblyName System.IO.Compression.FileSystem
$zip = [System.IO.Compression.ZipFile]::Open("$BUILD\app-unsigned.apk", 'Update')
try {
    foreach ($entry in @($zip.Entries | Where-Object { $_.FullName -match '^classes\d*\.dex$' })) { $entry.Delete() }
    foreach ($dex in $dexFiles) {
        [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, $dex.FullName, $dex.Name, [System.IO.Compression.CompressionLevel]::NoCompression) | Out-Null
    }
} finally { $zip.Dispose() }
& "$BT\zipalign.exe" -f -p 4 "$BUILD\app-unsigned.apk" "$BUILD\app-aligned.apk"
if ($LASTEXITCODE -ne 0) { throw 'zipalign failed' }

Write-Host '== 6/7 sign ==' -ForegroundColor Cyan
$apk = Join-Path $projectRoot $OutName
if (Test-Path -LiteralPath $apk) { Remove-Item -LiteralPath $apk -Force }
& "$BT\apksigner.bat" sign `
    --ks $Keystore --ks-key-alias $Alias `
    --ks-pass ("pass:" + $StorePass) --key-pass ("pass:" + $StorePass) `
    --min-sdk-version 24 --max-sdk-version 34 `
    --out $apk "$BUILD\app-aligned.apk"
if ($LASTEXITCODE -ne 0) { throw 'apksigner sign failed' }

Write-Host '== 7/7 verify ==' -ForegroundColor Cyan
& "$BT\apksigner.bat" verify --print-certs $apk
if ($LASTEXITCODE -ne 0) { throw 'apksigner verify failed' }
Write-Host ("APK OK: $apk (" + [math]::Round((Get-Item -LiteralPath $apk).Length / 1KB, 1) + " KB)") -ForegroundColor Green
