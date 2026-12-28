# هوش آفلاین (Hoosh Offline)

دستیار هوش مصنوعی چندوجهی و کاملاً آفلاین برای **اندروید (Capacitor + JNI/NDK)** و **وب (WebAssembly / ONNX)**.

## قابلیت‌ها و موتورهای هوش مصنوعی
- **چت متنی آفلاین (LLM GGUF):** اجرا روی اندروید با `llama.cpp` بومی (`libhoosh_llama.so`) و در مرورگر با `@wllama/wllama` WebAssembly.
- **بینایی ماشین و OCR (Vision):** تحلیل تصویر و اسناد روی اندروید با `llama.cpp` + `libmtmd` و فایل پروجکتور `mmproj.gguf`.
- **تولید تصویر و ویدیو (Diffusion):** تولید تصویر و فریم کلیدی ویدیو با `stable-diffusion.cpp` (`libsd_jni.so`) و کدگذاری `H.264 MP4` توسط `MediaCodec` اندروید.
- **تبدیل گفتار به متن و متن به گفتار (STT / TTS):** پیاده‌سازی بومی بر پایه `sherpa-onnx` برای Whisper (تشخیص گفتار) و Piper / Kokoro (خوانش صوتی فارسی و چندزبانه).
- **ساخت موسیقی آفلاین:** پشتیبانی از `Xenova/musicgen-small` (Q4 ONNX) با کش محلی.
- **پردازش پیوست‌های چت:** خواندن متن PDF (`pdfjs-dist`), Word DOCX (`jszip`)، تصویر، صدا و کدها به‌صورت آفلاین.

---

## پیش‌نیازها
- **نسخه وب:** Node.js 22+ و npm 10+
- **ساخت بومی اندروید (اختیاری روی سیستم محلی):**
  - Java 21 (JDK 21)
  - Android SDK (`platforms;android-35`, `build-tools;35.0.0`)
  - Android NDK `27.2.12479018` و CMake `3.22.1`
  - `python3`, `git`, `curl`, `openssl`

---

## نصب و اجرای نسخه وب (Local Development)

```bash
# 1. نصب وابستگی‌ها (بدون نیاز به flag اضافه)
npm install

# 2. اجرای سرور توسعه روی پورت 3000
npm run dev

# 3. بررسی TypeScript و ساخت نسخه نهایی وب
npm run lint
npm run build
```

---

## ساخت فایل نصبی اندروید (APK) در GitHub Actions

مخزن دارای ورک‌فلو آماده در `.github/workflows/build-apk.yml` است که با هر `push` یا اجرای دستی (`workflow_dispatch`) به‌طور خودکار تمام کتابخانه‌های بومی (`libhoosh_llama.so`, `libsd_jni.so`, `sherpa-onnx` و ...) را کامپایل و درون APK نهایی بسته‌بندی می‌کند.

### دریافت خروجی APK از GitHub
1. وارد تب **Actions** مخزن گیت‌هاب شوید و آخرین اجرای `Build HooshOffline Release APK (All Native AI Engines)` را باز کنید.
2. از بخش **Artifacts** فایل `HooshOffline-Android-Release-APK` را دانلود کنید.
3. در صورت زدن Git Tag (مانند `v1.0.0`)، فایل `HooshOffline.apk` به‌صورت خودکار در بخش **Releases** منتشر می‌شود.

### تنظیم امضای انتشار (Release Signing Secrets) — توصیه‌شده برای انتشار عمومی
در صورت تنظیم نکردن کلید اختصاصی، CI به‌صورت موقت یک keystore تصادفی (`openssl rand`) فقط برای تست ساخت تولید می‌کند. برای امضای پایدار انتشار، این ۴ مورد را در **Settings → Secrets and variables → Actions** مخزن ثبت کنید:

| نام Secret | توضیح |
|---|---|
| `ANDROID_KEYSTORE_BASE64` | محتوای فایل `.jks` یا `.keystore` تبدیل‌شده به Base64 (`base64 -w0 release.keystore`) |
| `ANDROID_KEYSTORE_PASS` | رمز Keystore |
| `ANDROID_KEY_ALIAS` | نام Alias کلید |
| `ANDROID_KEY_PASS` | رمز کلید (در صورت یکسان بودن، همان رمز Keystore) |

---

## ساخت محلی APK روی لینوکس (`scripts/build-apk.sh`)

```bash
# ساخت پیش‌فرض (Debug-signed APK بدون نیاز به keystore) در مسیر پلاگین/HooshOffline.apk
npm run build:apk
```

برای امضای نسخه **Release** روی سیستم محلی، متغیرهای محیطی زیر را پیش از اجرا مقداردهی کنید:

```bash
export ANDROID_KEYSTORE_PATH=/path/to/release.keystore
export ANDROID_KEYSTORE_PASS="your-keystore-password"
export ANDROID_KEY_ALIAS="your-key-alias"
export ANDROID_KEY_PASS="your-key-password"
npm run build:apk
```

> برای آزمایش محلی Release با یک کلید موقت (فقط برای تست شخصی، بدون ذخیره رمز ثابت در کد) می‌توانید `ALLOW_EPHEMERAL_SIGN=1 npm run build:apk` را اجرا کنید.

پس از پایان ساخت، فایل `HooshOffline.apk` در پوشه `پلاگین/` قرار می‌گیرد.

---

## ساختار پوشه‌های کلیدی
- `src/` — رابط کاربری React + Tailwind و لایه‌های مدیریت مدل و استودیوها
- `android/app/src/main/java/com/hooshoffline/app/` — پلاگین‌های Capacitor (`LlamaEnginePlugin.java`, `MultimodalEnginePlugin.java`, `SherpaEngineBridge.java`)
- `android/app/src/main/cpp/` — کدهای C++ JNI برای `llama.cpp` + `libmtmd` و `stable-diffusion.cpp`
- `.github/workflows/build-apk.yml` — پایپ‌لاین خودکار ساخت کامل APK در GitHub Actions
- `scripts/build-apk.sh` و `scripts/patch-sd-android.py` — اسکریپت‌های ساخت محلی و پچ NDK r27c
- `پلاگین/` — محل قرارگیری راهنما و خروجی `HooshOffline.apk` پس از ساخت
