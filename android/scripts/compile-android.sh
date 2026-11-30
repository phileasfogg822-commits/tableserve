#!/usr/bin/env bash
# TableServe Waiter — compile the FULL Android app (core + Compose UI) with
# kotlinc directly, using the cached Android SDK + Compose 1.5.4 jars.
# This is the Lubric-proven kotlinc-direct path: Gradle cannot run in this VM
# (it needs Java loopback TCP, which the sandbox blocks), so the APK itself is
# produced by Android Studio / CI — see README.md "Producing the APK".
# A clean exit here means every Kotlin file type-checks, including @Composable
# screens, against android.jar + the real Compose/Material3 artifacts.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SDK="$HOME/workspace/android-sdk"
JAVA_HOME="$SDK/jdk17"
export PATH="$JAVA_HOME/bin:$SDK/kotlinc/bin:$PATH"
DEPS="$SDK/deps"

# Android classes jars (the -android- variants) + plain JVM jars without an
# Android counterpart. The JVM multiplatform variants (ui-1.5.4.jar etc.) are
# deliberately excluded — they duplicate the android classes jars.
CP="$SDK/platforms/android-34/android.jar"
for j in "$DEPS"/*-classes.jar; do CP="$CP:$j"; done
CP="$CP:$DEPS/annotations-13.0.jar"
CP="$CP:$DEPS/annotation-1.7.0.jar"
CP="$CP:$DEPS/core-common-2.2.0.jar"
CP="$CP:$DEPS/lifecycle-common-2.7.0.jar"
CP="$CP:$DEPS/collection-jvm-1.3.0.jar"
CP="$CP:$DEPS/gson-2.10.1.jar"
CP="$CP:$DEPS/datastore-core-1.0.0.jar"
CP="$CP:$DEPS/datastore-preferences-core-1.0.0.jar"
CP="$CP:$DEPS/okhttp-4.12.0.jar"
CP="$CP:$DEPS/okio-3.6.0.jar"
CP="$CP:$DEPS/okio-jvm-3.6.0.jar"
CP="$CP:$DEPS/kotlinx-coroutines-core-jvm-1.7.3.jar"
CP="$CP:$DEPS/kotlinx-coroutines-android-1.7.3.jar"
CP="$CP:$DEPS/listenablefuture-9999.0-empty-to-avoid-conflict-with-guava.jar"

OUT="$ROOT/build/android"
rm -rf "$OUT"; mkdir -p "$OUT"

echo "== kotlinc + compose compiler 1.5.10: all app sources =="
# shellcheck disable=SC2086
kotlinc -cp "$CP" -d "$OUT" \
  -Xplugin="$DEPS/compiler-hosted-1.5.10.jar" \
  $(find "$ROOT/app/src/main/java" -name '*.kt')
echo "== OK: all sources compiled =="
