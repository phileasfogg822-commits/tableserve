#!/usr/bin/env bash
# TableServe Waiter — build a signed debug APK with kotlinc + aapt2 + d8 directly.
# Gradle cannot run in this VM (it needs Java loopback TCP, which the sandbox
# blocks), so this script is the local APK path. The canonical path is still
# Android Studio / CI (`./gradlew assembleDebug`), which also merges library
# manifests — this script merges library *resources* (via --extra-packages so
# each library's R class resolves) but does NOT merge library manifests.
# Output: build/tableserve-waiter-debug.apk (signed, zipaligned).
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SDK="$HOME/workspace/android-sdk"
JAVA_HOME="$SDK/jdk17"
export PATH="$JAVA_HOME/bin:$SDK/kotlinc/bin:$PATH"
DEPS="$SDK/deps"
BUILD="$ROOT/build"
AAPT="$SDK/build-tools/34.0.0/aapt2"
D8="$SDK/build-tools/34.0.0/d8"
ZIPALIGN="$SDK/build-tools/34.0.0/zipalign"
APKSIGNER="$SDK/build-tools/34.0.0/apksigner"

# 1. Compile all Kotlin sources (Compose UI included).
bash "$ROOT/scripts/compile-android.sh"

# 2. Compile app + library resources.
rm -rf "$BUILD/apk" "$BUILD/aar-res" "$BUILD/r-java"
mkdir -p "$BUILD/apk" "$BUILD/aar-res" "$BUILD/r-java"
"$AAPT" compile --dir "$ROOT/app/src/main/res" -o "$BUILD/apk/app-res.zip"

LIB_PKGS=()
LIB_ZIPS=()
for aar in "$DEPS"/*.aar; do
  name=$(basename "$aar" .aar)
  resdir="$BUILD/aar-res/$name"
  mkdir -p "$resdir"
  python3 - "$aar" "$resdir" <<'PY'
import sys, zipfile
aar, out = sys.argv[1], sys.argv[2]
with zipfile.ZipFile(aar) as z:
    names = [n for n in z.namelist() if n.startswith("res/") and not n.endswith("/")]
    for n in names:
        z.extract(n, out)
    m = z.read("AndroidManifest.xml") if "AndroidManifest.xml" in z.namelist() else b""
    open(out + "/AndroidManifest.xml", "wb").write(m)
print(len(names))
PY
  count=$(python3 -c "import zipfile; print(sum(1 for n in zipfile.ZipFile('$aar').namelist() if n.startswith('res/') and not n.endswith('/')))")
  if [ "$count" != "0" ]; then
    "$AAPT" compile --dir "$resdir/res" -o "$BUILD/apk/$name-res.zip"
    LIB_ZIPS+=("$BUILD/apk/$name-res.zip")
    # Binary AAR manifests: derive the package from the known artifact name.
    case "$name" in
      material3-*) pkg="androidx.compose.material3" ;;
      ui-android-*) pkg="androidx.compose.ui" ;;
      ui-graphics-android-*) pkg="androidx.compose.ui.graphics" ;;
      ui-text-android-*) pkg="androidx.compose.ui.text" ;;
      ui-unit-android-*) pkg="androidx.compose.ui.unit" ;;
      ui-tooling-preview-android-*) pkg="androidx.compose.ui.tooling.preview" ;;
      foundation-android-*) pkg="androidx.compose.foundation" ;;
      foundation-layout-android-*) pkg="androidx.compose.foundation.layout" ;;
      animation-core-android-*) pkg="androidx.compose.animation.core" ;;
      runtime-android-*) pkg="androidx.compose.runtime" ;;
      runtime-saveable-android-*) pkg="androidx.compose.runtime.saveable" ;;
      activity-*) pkg="androidx.activity" ;;
      activity-compose-*) pkg="androidx.activity.compose" ;;
      activity-ktx-*) pkg="androidx.activity" ;;
      core-*) pkg="androidx.core" ;;
      core-ktx-*) pkg="androidx.core" ;;
      lifecycle-*) pkg="androidx.lifecycle" ;;
      savedstate-*) pkg="androidx.savedstate" ;;
      navigation-*) pkg="androidx.navigation" ;;
      datastore-*) pkg="androidx.datastore" ;;
      room-*) pkg="androidx.room" ;;
      sqlite-*) pkg="androidx.sqlite.db" ;;
      startup-runtime-*) pkg="androidx.startup" ;;
      profileinstaller-*) pkg="androidx.profileinstaller" ;;
      tracing-ktx-*) pkg="androidx.tracing" ;;
      annotation-experimental-*) pkg="androidx.annotation.experimental" ;;
      customview-poolingcontainer-*) pkg="androidx.customview.poolingcontainer" ;;
      *) pkg="" ;;
    esac
    if [ -n "$pkg" ]; then LIB_PKGS+=("$pkg"); fi
  fi
done
EXTRA=$(IFS=:; echo "${LIB_PKGS[*]}")
echo "library resource packages: $EXTRA"

# 3. Link: manifest + all resources -> APK skeleton + R.java (app + libraries).
LINK_ARGS=(-o "$BUILD/apk/app.apk.unaligned" --manifest "$ROOT/app/src/main/AndroidManifest.xml"
  -I "$SDK/platforms/android-34/android.jar" --java "$BUILD/r-java"
  -R "$BUILD/apk/app-res.zip" --auto-add-overlay)
for z in "${LIB_ZIPS[@]}"; do LINK_ARGS+=(-R "$z"); done
[ -n "$EXTRA" ] && LINK_ARGS+=(--extra-packages "$EXTRA")
"$AAPT" link "${LINK_ARGS[@]}"
find "$BUILD/r-java" -name 'R.java' | head -n 20

# 4. Compile R.java + jar app classes.
mkdir -p "$BUILD/r-classes"
javac -cp "$SDK/platforms/android-34/android.jar" -d "$BUILD/r-classes" $(find "$BUILD/r-java" -name 'R.java')
jar --create --file "$BUILD/app-classes.jar" -C "$BUILD/android" . -C "$BUILD/r-classes" .

# 5. Dex everything (app + libraries + kotlin stdlib).
CP_JARS=""
for j in "$DEPS"/*-classes.jar; do CP_JARS="$CP_JARS $j"; done
CP_JARS="$CP_JARS $DEPS/annotations-13.0.jar $DEPS/annotation-1.7.0.jar $DEPS/core-common-2.2.0.jar $DEPS/lifecycle-common-2.7.0.jar $DEPS/collection-jvm-1.3.0.jar $DEPS/gson-2.10.1.jar $DEPS/okhttp-4.12.0.jar $DEPS/okio-jvm-3.6.0.jar $DEPS/kotlinx-coroutines-core-jvm-1.7.3.jar $DEPS/kotlinx-coroutines-android-1.7.3.jar $DEPS/datastore-core-1.0.0.jar $DEPS/datastore-preferences-core-1.0.0.jar $DEPS/listenablefuture-9999.0-empty-to-avoid-conflict-with-guava.jar $SDK/kotlinc/lib/kotlin-stdlib.jar"
rm -rf "$BUILD/dex" && mkdir -p "$BUILD/dex"
"$D8" --lib "$SDK/platforms/android-34/android.jar" --min-api 26 --release --output "$BUILD/dex" "$BUILD/app-classes.jar" $CP_JARS

# 6. Assemble, align, sign.
APK="$BUILD/tableserve-waiter-debug.apk"
cp "$BUILD/apk/app.apk.unaligned" "$BUILD/apk/unsigned.apk"
python3 - "$BUILD/apk/unsigned.apk" "$BUILD/dex/classes.dex" "$BUILD/dex/classes2.dex" <<'PY'
import sys, zipfile
apk, *dexes = sys.argv[1:]
with zipfile.ZipFile(apk, "a", zipfile.ZIP_DEFLATED) as z:
    for d in dexes:
        z.write(d, d.split("/")[-1])
print("dex added")
PY
"$ZIPALIGN" -f 4 "$BUILD/apk/unsigned.apk" "$APK"
if [ ! -f "$BUILD/debug.keystore" ]; then
  keytool -genkeypair -keystore "$BUILD/debug.keystore" -storepass android -alias androiddebugkey \
    -keypass android -keyalg RSA -keysize 2048 -validity 10000 \
    -dname "CN=Android Debug,O=Android,C=US" -noprompt
fi
"$APKSIGNER" sign --ks "$BUILD/debug.keystore" --ks-pass pass:android --key-pass pass:android --out "$APK" "$APK"
"$APKSIGNER" verify --verbose "$APK"
ls -la "$APK"
python3 -c "
import zipfile
z = zipfile.ZipFile('$APK')
print('entries:', sorted(z.namelist()))
"
echo "== APK ready: $APK =="
