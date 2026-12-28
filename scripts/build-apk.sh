#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SDK_DIR="${ANDROID_HOME:-/opt/android-sdk}"
JAVA_DIR="${JAVA_HOME:-/usr/lib/jvm/java-21-openjdk-amd64}"
WORK_DIR="/tmp/android-build-env"
GRADLE_CACHE="/tmp/gradle-home"
OUT_DIR="$ROOT_DIR/app Android"

export CAPACITOR_BUILD=true
export ANDROID_HOME="$SDK_DIR"
export ANDROID_SDK_ROOT="$SDK_DIR"
export JAVA_HOME="$JAVA_DIR"
export GRADLE_USER_HOME="$GRADLE_CACHE"
export CMAKE_BUILD_PARALLEL_LEVEL=2

cd "$ROOT_DIR"
npm run build
npx cap sync android

rm -rf "$WORK_DIR"
mkdir -p "$WORK_DIR/node_modules/@capacitor"
cp -r "$ROOT_DIR/android" "$WORK_DIR/android"
cp -r "$ROOT_DIR/node_modules/@capacitor/android" "$WORK_DIR/node_modules/@capacitor/android"

sed -i 's/gradle-8.11.1-all.zip/gradle-8.11.1-bin.zip/' "$WORK_DIR/android/gradle/wrapper/gradle-wrapper.properties"
printf "sdk.dir=%s\n" "$SDK_DIR" > "$WORK_DIR/android/local.properties"
printf "org.gradle.jvmargs=-Xmx768m -XX:MaxMetaspaceSize=384m\norg.gradle.parallel=false\nandroid.useAndroidX=true\n" > "$WORK_DIR/android/gradle.properties"
chmod +x "$WORK_DIR/android/gradlew"

"$WORK_DIR/android/gradlew" -p "$WORK_DIR/android" assembleDebug --no-daemon --max-workers=1

mkdir -p "$OUT_DIR"
cp "$WORK_DIR/android/app/build/outputs/apk/debug/app-debug.apk" "$OUT_DIR/HooshOffline.apk"
rm -rf "$WORK_DIR"

ls -lh "$OUT_DIR/HooshOffline.apk"
