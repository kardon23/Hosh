#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SDK_DIR="${ANDROID_HOME:-/opt/android-sdk}"
NDK_DIR="${ANDROID_NDK_HOME:-$SDK_DIR/ndk/27.2.12479018}"
JAVA_DIR="${JAVA_HOME:-/usr/lib/jvm/java-21-openjdk-amd64}"
WORK_DIR="/tmp/hoosh-android-build"
SD_SRC="/tmp/hoosh-sd-src"
SD_BUILD="/tmp/hoosh-sd-build"
GRADLE_CACHE="${GRADLE_USER_HOME:-/tmp/gradle-home}"
OUT_DIR="$ROOT_DIR/پلاگین"

export CAPACITOR_BUILD=true
export ANDROID_HOME="$SDK_DIR"
export ANDROID_SDK_ROOT="$SDK_DIR"
export JAVA_HOME="$JAVA_DIR"
export GRADLE_USER_HOME="$GRADLE_CACHE"

cd "$ROOT_DIR"
npm install
npm run build
npx cap sync android

# 1. Fetch Sherpa-ONNX v2.0.3 arm64-v8a native libraries
mkdir -p "$ROOT_DIR/android/app/src/main/jniLibs/arm64-v8a" /tmp/hoosh-sherpa
curl -sSL -o /tmp/sherpa-onnx.tar.bz2 "https://github.com/k2-fsa/sherpa-onnx/releases/download/v2.0.3/sherpa-onnx-v2.0.3-android.tar.bz2"
tar -xjf /tmp/sherpa-onnx.tar.bz2 -C /tmp/hoosh-sherpa
find /tmp/hoosh-sherpa -path "*arm64-v8a/*.so" -exec cp -f {} "$ROOT_DIR/android/app/src/main/jniLibs/arm64-v8a/" \;
rm -rf /tmp/sherpa-onnx.tar.bz2 /tmp/hoosh-sherpa

# 2. Build Stable Diffusion JNI (libsd_jni.so)
rm -rf "$SD_SRC" "$SD_BUILD"
git clone --depth 1 https://github.com/leejet/stable-diffusion.cpp.git "$SD_SRC"
git -C "$SD_SRC" submodule update --init --depth 1 ggml || true
python3 "$ROOT_DIR/scripts/patch-sd-android.py" "$SD_SRC"

CMAKE_BIN=$(find "$SDK_DIR/cmake" -name cmake -type f | head -n 1)
NINJA_BIN=$(find "$SDK_DIR/cmake" -name ninja -type f | head -n 1)

"$CMAKE_BIN" -S "$ROOT_DIR/android/app/src/main/cpp/sd_jni" -B "$SD_BUILD" \
  -G Ninja \
  -DCMAKE_MAKE_PROGRAM="$NINJA_BIN" \
  -DCMAKE_TOOLCHAIN_FILE="$NDK_DIR/build/cmake/android.toolchain.cmake" \
  -DANDROID_ABI=arm64-v8a \
  -DANDROID_PLATFORM=android-26 \
  -DANDROID_STL=c++_shared \
  -DCMAKE_BUILD_TYPE=Release \
  -DCMAKE_DISABLE_PRECOMPILE_HEADERS=ON \
  -DSD_CPP_DIR="$SD_SRC" \
  -DSD_WEBP=OFF \
  -DSD_WEBM=OFF

"$CMAKE_BIN" --build "$SD_BUILD" --target sd_jni -j 2
"$NDK_DIR/toolchains/llvm/prebuilt/linux-x86_64/bin/llvm-strip" --strip-unneeded "$SD_BUILD/libsd_jni.so"
cp -f "$SD_BUILD/libsd_jni.so" "$ROOT_DIR/android/app/src/main/jniLibs/arm64-v8a/libsd_jni.so"
rm -rf "$SD_SRC" "$SD_BUILD"

# 3. Build Release APK cleanly inside staged temp directory
rm -rf "$WORK_DIR"
mkdir -p "$WORK_DIR/node_modules/@capacitor"
cp -r "$ROOT_DIR/android" "$WORK_DIR/android"
cp -r "$ROOT_DIR/node_modules/@capacitor/android" "$WORK_DIR/node_modules/@capacitor/android"

printf "sdk.dir=%s\n" "$SDK_DIR" > "$WORK_DIR/android/local.properties"
chmod +x "$WORK_DIR/android/gradlew"
"$WORK_DIR/android/gradlew" -p "$WORK_DIR/android" :app:assembleRelease --no-daemon

# 4. Align & sign Release APK into پلاگین/HooshOffline.apk
BUILD_TOOLS="$SDK_DIR/build-tools/35.0.0"
UNSIGNED_APK=$(find "$WORK_DIR/android/app/build/outputs/apk/release" -name "*.apk" | head -n 1)
KS_PATH="/tmp/hoosh-release.keystore"
ALIGNED_APK="/tmp/HooshOffline-aligned.apk"

mkdir -p "$OUT_DIR"
keytool -genkeypair -v \
  -keystore "$KS_PATH" \
  -alias "hooshoffline" \
  -keyalg RSA -keysize 2048 -validity 10000 \
  -storepass "hooshOfflineRelease2026" -keypass "hooshOfflineRelease2026" \
  -dname "CN=HooshOffline, OU=MobileAI, O=HooshOffline, L=Tehran, C=IR"

"$BUILD_TOOLS/zipalign" -f -p 4 "$UNSIGNED_APK" "$ALIGNED_APK"
"$BUILD_TOOLS/apksigner" sign \
  --ks "$KS_PATH" \
  --ks-key-alias "hooshoffline" \
  --ks-pass "pass:hooshOfflineRelease2026" \
  --key-pass "pass:hooshOfflineRelease2026" \
  --out "$OUT_DIR/HooshOffline.apk" \
  "$ALIGNED_APK"

"$BUILD_TOOLS/apksigner" verify --verbose "$OUT_DIR/HooshOffline.apk"
rm -rf "$WORK_DIR" "$KS_PATH" "$ALIGNED_APK"
ls -lh "$OUT_DIR/HooshOffline.apk"
