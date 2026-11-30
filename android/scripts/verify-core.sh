#!/usr/bin/env bash
# TableServe Waiter — verify the pure-Kotlin core + live API integration on this VM.
# Compiles core + JVM test with kotlinc (no Gradle, no Android) and runs them
# against a TableServe cloud. Needs the cloud on :8110 first:
#   cd /tmp/ts-local && PORT=8110 node server/index.js
#   (a throwaway copy of ~/workspace/tableserve/server; never the live VPS data)
# Override the cloud with TS_BASE_URL=http://72.61.115.120:8110
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SDK="$HOME/workspace/android-sdk"
JAVA_HOME="$SDK/jdk17"
export PATH="$JAVA_HOME/bin:$SDK/kotlinc/bin:$PATH"
BASE="${TS_BASE_URL:-http://127.0.0.1:8110}"

DEPS="$SDK/deps"
CP="$DEPS/gson-2.10.1.jar:$DEPS/okhttp-4.12.0.jar:$DEPS/okio-3.6.0.jar:$DEPS/okio-jvm-3.6.0.jar:$DEPS/kotlinx-coroutines-core-jvm-1.7.3.jar"
OUT="$ROOT/build/jvmtest"
rm -rf "$OUT"; mkdir -p "$OUT/fixtures"
cp "$ROOT/jvmtest/fixtures/"*.json "$OUT/fixtures/"

echo "== kotlinc: core + jvmtest =="
kotlinc -cp "$CP" -d "$OUT" \
  "$ROOT/app/src/main/java/com/tableserve/waiter/core/Models.kt" \
  "$ROOT/app/src/main/java/com/tableserve/waiter/core/Api.kt" \
  "$ROOT/app/src/main/java/com/tableserve/waiter/core/Billing.kt" \
  "$ROOT/app/src/main/java/com/tableserve/waiter/core/OfflineQueue.kt" \
  "$ROOT/jvmtest/Main.kt"

echo "== run: TS_BASE_URL=$BASE =="
TS_BASE_URL="$BASE" java -cp "$OUT:$CP:$SDK/kotlinc/lib/kotlin-stdlib.jar" \
  com.tableserve.waiter.jvmtest.MainKt

echo "== live API flow (curl) =="
bash "$ROOT/scripts/verify-api.sh"
