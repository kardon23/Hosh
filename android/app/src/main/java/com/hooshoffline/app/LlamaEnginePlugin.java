package com.hooshoffline.app;

import android.app.Activity;
import android.app.ActivityManager;
import android.content.ContentResolver;
import android.content.Context;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.os.PowerManager;
import android.os.StatFs;
import android.provider.OpenableColumns;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.BufferedInputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;

@CapacitorPlugin(name = "LlamaEngine")
public class LlamaEnginePlugin extends Plugin {
    private static boolean nativeLibLoaded = false;

    static {
        try {
            System.loadLibrary("hoosh_llama");
            nativeLibLoaded = true;
        } catch (Throwable ignored) {
            nativeLibLoaded = false;
        }
    }

    private static class DownloadControl {
        final AtomicBoolean cancelled = new AtomicBoolean(false);
        final AtomicBoolean keepPartial = new AtomicBoolean(false);
    }

    private static final AtomicBoolean globalEmergencyStop = new AtomicBoolean(false);
    private final ExecutorService inferenceExecutor = Executors.newSingleThreadExecutor();
    private final ExecutorService downloadExecutor = Executors.newCachedThreadPool();
    private final Map<String, DownloadControl> activeDownloads = new ConcurrentHashMap<>();
    private final AtomicBoolean stopFlag = new AtomicBoolean(false);
    private final AtomicBoolean isGenerating = new AtomicBoolean(false);

    private static final String[] CATEGORIES = {
        "general", "coding", "image", "video", "music", "audio", "translation"
    };

    private interface TokenCallback {
        void onTokenBytes(byte[] utf8Bytes);
    }

    public static void requestEmergencyStopOnLowMemory() {
        globalEmergencyStop.set(true);
    }

    private native String nativeGetCpuFeatures();
    private native boolean nativeLoadModel(String path, int nCtx, int nThreads, boolean useGpu);
    private native boolean nativeLoadVisionModel(String modelPath, String mmprojPath, int nCtx, int nThreads);
    private native boolean nativeSupportsVision();
    private native void nativeUnloadModel();
    private native void nativeStopGeneration();
    private native int nativeGetAppliedContextSize();
    private native int nativeGetModelNLayer();
    private native int nativeGetVocabSize();
    private native int nativeGenerateChat(
        String[] roles,
        String[] contents,
        int maxTokens,
        float temperature,
        float topP,
        float repeatPenalty,
        TokenCallback callback
    );
    private native int nativeGenerateVisionChat(
        String[] roles,
        String[] contents,
        String[] imagePaths,
        int maxTokens,
        float temperature,
        float topP,
        float repeatPenalty,
        TokenCallback callback
    );

    private File getModelsRootDir() {
        File root = new File(getContext().getFilesDir(), "HooshOffline/models");
        if (!root.exists()) {
            root.mkdirs();
        }
        return root;
    }

    private String sanitizeCategory(String cat) {
        if (cat != null) {
            for (String allowed : CATEGORIES) {
                if (allowed.equals(cat)) {
                    return cat;
                }
            }
        }
        return "general";
    }

    private String sanitizeFilename(String name) {
        if (name == null || name.trim().isEmpty()) {
            return "model.gguf";
        }
        String base = new File(name).getName().replaceAll("[^A-Za-z0-9._-]", "_");
        return base.isEmpty() ? "model.gguf" : base;
    }

    private File resolveManagedFile(String filePath) throws Exception {
        File root = new File(getContext().getFilesDir(), "HooshOffline").getCanonicalFile();
        File target = new File(filePath).getCanonicalFile();
        if (!target.getPath().startsWith(root.getPath() + File.separator)) {
            throw new SecurityException("مسیر فایل خارج از پوشه اختصاصی برنامه مجاز نیست.");
        }
        return target;
    }

    private int[] readGgufHeader(File file) {
        int[] res = new int[]{0, 0};
        if (file == null || !file.exists() || !file.isFile() || file.length() < 8) {
            return res;
        }
        byte[] header = new byte[8];
        try (FileInputStream fis = new FileInputStream(file)) {
            int read = fis.read(header);
            if (read == 8 && header[0] == 'G' && header[1] == 'G' && header[2] == 'U' && header[3] == 'F') {
                int ver = (header[4] & 0xFF)
                    | ((header[5] & 0xFF) << 8)
                    | ((header[6] & 0xFF) << 16)
                    | ((header[7] & 0xFF) << 24);
                if (ver >= 1 && ver <= 10) {
                    res[0] = 1;
                    res[1] = ver;
                }
            }
        } catch (Exception ignored) {
        }
        return res;
    }

    @PluginMethod
    public void getSystemResources(PluginCall call) {
        JSObject out = new JSObject();
        try {
            ActivityManager am = (ActivityManager) getContext().getSystemService(Context.ACTIVITY_SERVICE);
            ActivityManager.MemoryInfo mi = new ActivityManager.MemoryInfo();
            if (am != null) {
                am.getMemoryInfo(mi);
                out.put("totalRamBytes", mi.totalMem);
                out.put("availableRamBytes", mi.availMem);
                out.put("lowMemory", mi.lowMemory);
            } else {
                out.put("totalRamBytes", 0);
                out.put("availableRamBytes", 0);
                out.put("lowMemory", false);
            }

            StatFs statFs = new StatFs(getContext().getFilesDir().getAbsolutePath());
            out.put("freeStorageBytes", statFs.getAvailableBytes());
            out.put("totalStorageBytes", statFs.getTotalBytes());
            out.put("cpuCores", Runtime.getRuntime().availableProcessors());
            String abi = (Build.SUPPORTED_ABIS != null && Build.SUPPORTED_ABIS.length > 0)
                ? Build.SUPPORTED_ABIS[0]
                : "arm64-v8a";
            out.put("abi", abi);
            JSArray abisArr = new JSArray();
            if (Build.SUPPORTED_ABIS != null) {
                for (String a : Build.SUPPORTED_ABIS) {
                    abisArr.put(a);
                }
            }
            out.put("supportedAbis", abisArr);
            out.put("is64Bit", Build.SUPPORTED_64_BIT_ABIS != null && Build.SUPPORTED_64_BIT_ABIS.length > 0);

            JSArray featuresArr = new JSArray();
            if (nativeLibLoaded) {
                try {
                    String featCsv = nativeGetCpuFeatures();
                    if (featCsv != null && !featCsv.isEmpty()) {
                        for (String f : featCsv.split(",")) {
                            if (!f.trim().isEmpty()) {
                                featuresArr.put(f.trim());
                            }
                        }
                    }
                } catch (Throwable ignored) {
                }
            }
            out.put("cpuFeatures", featuresArr);
            out.put("appModelsDir", getModelsRootDir().getAbsolutePath());
            out.put("deviceBrand", Build.MANUFACTURER != null ? Build.MANUFACTURER : "");
            out.put("deviceModel", Build.MODEL != null ? Build.MODEL : "");
            out.put("androidVersion", Build.VERSION.RELEASE != null ? Build.VERSION.RELEASE : "");
            String soc = "";
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && Build.SOC_MODEL != null) {
                soc = Build.SOC_MODEL;
            } else if (Build.HARDWARE != null) {
                soc = Build.HARDWARE;
            }
            out.put("socModel", soc);
            out.put("nativeEngineReady", nativeLibLoaded);
            call.resolve(out);
        } catch (Exception e) {
            call.reject("خطا در خواندن مشخصات سخت‌افزاری دستگاه: " + e.getMessage());
        }
    }

    @PluginMethod
    public void listInternalModels(PluginCall call) {
        JSArray list = new JSArray();
        File modelsRoot = getModelsRootDir();
        for (String cat : CATEGORIES) {
            File catDir = new File(modelsRoot, cat);
            if (!catDir.exists() || !catDir.isDirectory()) {
                continue;
            }
            File[] files = catDir.listFiles();
            if (files == null) continue;
            for (File f : files) {
                if (!f.isFile() || f.getName().endsWith(".part")) {
                    continue;
                }
                int[] gguf = readGgufHeader(f);
                JSObject item = new JSObject();
                item.put("filename", f.getName());
                item.put("category", cat);
                item.put("filePath", f.getAbsolutePath());
                item.put("fileSize", f.length());
                item.put("verifiedGguf", gguf[0] == 1);
                item.put("ggufVersion", gguf[1]);
                list.put(item);
            }
        }
        JSObject res = new JSObject();
        res.put("models", list);
        call.resolve(res);
    }

    @PluginMethod
    public void verifyGgufFile(PluginCall call) {
        String filePath = call.getString("filePath", "");
        if (filePath == null || filePath.isEmpty()) {
            JSObject invalid = new JSObject();
            invalid.put("valid", false);
            invalid.put("version", 0);
            invalid.put("fileSize", 0);
            invalid.put("reason", "مسیر فایل مدل خالی است.");
            call.resolve(invalid);
            return;
        }
        File file = new File(filePath);
        if (!file.exists() || !file.isFile()) {
            JSObject invalid = new JSObject();
            invalid.put("valid", false);
            invalid.put("version", 0);
            invalid.put("fileSize", 0);
            invalid.put("reason", "فایل مدل روی حافظه دستگاه پیدا نشد.");
            call.resolve(invalid);
            return;
        }
        int[] gguf = readGgufHeader(file);
        JSObject out = new JSObject();
        out.put("valid", gguf[0] == 1);
        out.put("version", gguf[1]);
        out.put("fileSize", file.length());
        if (gguf[0] != 1) {
            out.put("reason", "سربرگ فایل با استاندارد GGUF همخوانی ندارد یا فایل خراب است.");
        }
        call.resolve(out);
    }

    @PluginMethod
    public void downloadModel(PluginCall call) {
        String downloadId = call.getString("downloadId");
        String urlStr = call.getString("url");
        String category = sanitizeCategory(call.getString("category"));
        String filename = sanitizeFilename(call.getString("filename"));
        long expectedSize = call.getLong("expectedSize", 0L);

        if (downloadId == null || urlStr == null || !urlStr.startsWith("https://")) {
            call.reject("آدرس دانلود یا شناسه نامعتبر است.");
            return;
        }

        DownloadControl control = new DownloadControl();
        activeDownloads.put(downloadId, control);

        downloadExecutor.execute(() -> {
            File catDir = new File(getModelsRootDir(), category);
            if (!catDir.exists()) catDir.mkdirs();
            File finalFile = new File(catDir, filename);
            File partFile = new File(catDir, filename + ".part");
            HttpURLConnection conn = null;
            PowerManager.WakeLock wakeLock = null;

            try {
                long existingPartBytes = (partFile.exists() && partFile.isFile()) ? partFile.length() : 0L;
                if (expectedSize > 0) {
                    StatFs statFs = new StatFs(catDir.getAbsolutePath());
                    long freeBytes = statFs.getAvailableBytes();
                    long neededBytes = Math.max(0L, expectedSize - existingPartBytes) + (150L * 1024L * 1024L);
                    if (freeBytes < neededBytes) {
                        throw new Exception("فضای ذخیره‌سازی گوشی برای دانلود این مدل کافی نیست.");
                    }
                }
                try {
                    PowerManager pm = (PowerManager) getContext().getSystemService(Context.POWER_SERVICE);
                    if (pm != null) {
                        wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "HooshOffline:ModelDownload");
                        wakeLock.acquire(60 * 60 * 1000L);
                    }
                } catch (Exception ignored) {
                }

                long existingOffset = (partFile.exists() && partFile.isFile()) ? partFile.length() : 0L;
                boolean requireGgufMagic = filename.toLowerCase().endsWith(".gguf");
                if (existingOffset >= 4 && requireGgufMagic) {
                    byte[] partMagic = new byte[4];
                    try (FileInputStream checkFis = new FileInputStream(partFile)) {
                        if (checkFis.read(partMagic) < 4
                            || partMagic[0] != 'G'
                            || partMagic[1] != 'G'
                            || partMagic[2] != 'U'
                            || partMagic[3] != 'F') {
                            partFile.delete();
                            existingOffset = 0L;
                        }
                    } catch (Exception ignored) {
                        partFile.delete();
                        existingOffset = 0L;
                    }
                }

                String currentUrl = urlStr;
                int redirects = 0;
                int responseCode = 0;
                while (redirects < 6) {
                    URL url = new URL(currentUrl);
                    conn = (HttpURLConnection) url.openConnection();
                    conn.setInstanceFollowRedirects(false);
                    conn.setConnectTimeout(20000);
                    conn.setReadTimeout(30000);
                    conn.setRequestProperty("User-Agent", "HooshOffline-Android/1.0");
                    if (existingOffset > 0) {
                        conn.setRequestProperty("Range", "bytes=" + existingOffset + "-");
                    }
                    responseCode = conn.getResponseCode();
                    if (responseCode == HttpURLConnection.HTTP_MOVED_PERM
                        || responseCode == HttpURLConnection.HTTP_MOVED_TEMP
                        || responseCode == 307
                        || responseCode == 308) {
                        String loc = conn.getHeaderField("Location");
                        conn.disconnect();
                        if (loc == null || loc.isEmpty()) {
                            throw new Exception("مسیر ریدایرکت دانلود نامعتبر است.");
                        }
                        currentUrl = new URL(url, loc).toString();
                        redirects++;
                        continue;
                    }
                    if (responseCode == 416 && existingOffset > 0) {
                        conn.disconnect();
                        partFile.delete();
                        existingOffset = 0L;
                        redirects++;
                        continue;
                    }
                    if (responseCode < 200 || responseCode >= 300) {
                        throw new Exception("خطای سرور دانلود (کد " + responseCode + ")");
                    }
                    break;
                }

                if (conn == null) {
                    throw new Exception("اتصال دانلود برقرار نشد.");
                }

                boolean appendMode = (responseCode == HttpURLConnection.HTTP_PARTIAL) && existingOffset > 0;
                if (!appendMode) {
                    existingOffset = 0L;
                }

                long contentLength = conn.getContentLengthLong();
                long totalBytes = contentLength > 0
                    ? (appendMode ? existingOffset + contentLength : contentLength)
                    : expectedSize;

                try (InputStream in = new BufferedInputStream(conn.getInputStream(), 65536);
                     FileOutputStream fos = new FileOutputStream(partFile, appendMode)) {
                    byte[] buffer = new byte[65536];
                    int bytesRead;
                    long received = existingOffset;
                    boolean magicChecked = !requireGgufMagic || appendMode;
                    long lastEmitMs = System.currentTimeMillis();
                    long bytesSinceEmit = 0;

                    while ((bytesRead = in.read(buffer)) != -1) {
                        if (control.cancelled.get()) {
                            fos.flush();
                            fos.close();
                            if (!control.keepPartial.get() && partFile.exists()) {
                                partFile.delete();
                            }
                            call.reject("CANCELLED");
                            return;
                        }
                        if (!magicChecked && received == 0 && bytesRead >= 4) {
                            magicChecked = true;
                            if (buffer[0] != 'G' || buffer[1] != 'G' || buffer[2] != 'U' || buffer[3] != 'F') {
                                throw new Exception("فایل دریافتی دارای سربرگ معتبر GGUF نیست.");
                            }
                        }
                        fos.write(buffer, 0, bytesRead);
                        received += bytesRead;
                        bytesSinceEmit += bytesRead;

                        long now = System.currentTimeMillis();
                        if (now - lastEmitMs >= 300) {
                            double sec = Math.max(0.1, (now - lastEmitMs) / 1000.0);
                            JSObject ev = new JSObject();
                            ev.put("downloadId", downloadId);
                            ev.put("receivedBytes", received);
                            ev.put("totalBytes", totalBytes);
                            int pct = totalBytes > 0 ? (int) Math.min(99, Math.round((received * 100.0) / totalBytes)) : 50;
                            ev.put("progress", pct);
                            ev.put("speedBytesPerSec", Math.round(bytesSinceEmit / sec));
                            notifyListeners("downloadProgress", ev);
                            lastEmitMs = now;
                            bytesSinceEmit = 0;
                        }
                    }

                    fos.flush();
                    if (received <= 0 || (totalBytes > 0 && received < totalBytes * 0.98)) {
                        throw new Exception("دانلود فایل ناقص متوقف شد.");
                    }
                }

                if (finalFile.exists()) {
                    finalFile.delete();
                }
                if (!partFile.renameTo(finalFile)) {
                    throw new Exception("خطا در ذخیره نهایی فایل مدل روی حافظه گوشی.");
                }

                int[] gguf = readGgufHeader(finalFile);
                if (requireGgufMagic && gguf[0] != 1) {
                    finalFile.delete();
                    throw new Exception("سربرگ فایل پس از دانلود با استاندارد GGUF مطابقت نداشت.");
                }

                JSObject doneEv = new JSObject();
                doneEv.put("downloadId", downloadId);
                doneEv.put("receivedBytes", finalFile.length());
                doneEv.put("totalBytes", finalFile.length());
                doneEv.put("progress", 100);
                doneEv.put("speedBytesPerSec", 0);
                notifyListeners("downloadProgress", doneEv);

                JSObject out = new JSObject();
                out.put("filePath", finalFile.getAbsolutePath());
                out.put("fileSize", finalFile.length());
                out.put("verifiedGguf", gguf[0] == 1);
                out.put("ggufVersion", gguf[1]);
                call.resolve(out);
            } catch (Exception e) {
                if (!control.keepPartial.get() && partFile.exists()) {
                    partFile.delete();
                }
                if (!"CANCELLED".equals(e.getMessage())) {
                    call.reject(e.getMessage() != null ? e.getMessage() : "خطا در دانلود مدل");
                }
            } finally {
                if (wakeLock != null && wakeLock.isHeld()) {
                    try {
                        wakeLock.release();
                    } catch (Exception ignored) {
                    }
                }
                if (conn != null) conn.disconnect();
                activeDownloads.remove(downloadId);
            }
        });
    }

    @PluginMethod
    public void cancelDownload(PluginCall call) {
        String downloadId = call.getString("downloadId");
        boolean keepPartial = call.getBoolean("keepPartial", false);
        if (downloadId != null) {
            DownloadControl control = activeDownloads.get(downloadId);
            if (control != null) {
                control.keepPartial.set(keepPartial);
                control.cancelled.set(true);
            }
        }
        call.resolve();
    }

    @PluginMethod
    public void deleteModelFile(PluginCall call) {
        String filePath = call.getString("filePath", "");
        boolean deleted = false;
        if (filePath != null && !filePath.isEmpty()) {
            try {
                File target = resolveManagedFile(filePath);
                if (target.exists()) {
                    deleted = target.delete();
                }
                File part = new File(target.getAbsolutePath() + ".part");
                if (part.exists()) {
                    part.delete();
                }
            } catch (Exception e) {
                call.reject(e.getMessage());
                return;
            }
        }
        JSObject out = new JSObject();
        out.put("deleted", deleted);
        call.resolve(out);
    }

    @PluginMethod
    public void pickAndImportGgufFile(PluginCall call) {
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType("*/*");
        intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        startActivityForResult(call, intent, "handlePickedGgufResult");
    }

    @ActivityCallback
    private void handlePickedGgufResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        if (result.getResultCode() != Activity.RESULT_OK || result.getData() == null || result.getData().getData() == null) {
            call.reject("CANCELLED");
            return;
        }
        Uri uri = result.getData().getData();
        String category = sanitizeCategory(call.getString("category"));

        downloadExecutor.execute(() -> {
            ContentResolver cr = getContext().getContentResolver();
            String displayName = "imported-model.gguf";
            try (Cursor cursor = cr.query(uri, null, null, null, null)) {
                if (cursor != null && cursor.moveToFirst()) {
                    int nameIdx = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME);
                    if (nameIdx >= 0) {
                        String found = cursor.getString(nameIdx);
                        if (found != null && !found.trim().isEmpty()) {
                            displayName = found.trim();
                        }
                    }
                }
            } catch (Exception ignored) {
            }

            String safeName = sanitizeFilename(displayName);
            File catDir = new File(getModelsRootDir(), category);
            if (!catDir.exists()) catDir.mkdirs();
            File dest = new File(catDir, safeName);
            File part = new File(catDir, safeName + ".part");

            try (InputStream in = new BufferedInputStream(cr.openInputStream(uri), 65536)) {
                byte[] header = new byte[8];
                int hdrRead = in.read(header);
                if (hdrRead < 8 || header[0] != 'G' || header[1] != 'G' || header[2] != 'U' || header[3] != 'F') {
                    call.reject("فایل انتخاب‌شده دارای سربرگ استاندارد GGUF نیست.");
                    return;
                }
                int ver = (header[4] & 0xFF)
                    | ((header[5] & 0xFF) << 8)
                    | ((header[6] & 0xFF) << 16)
                    | ((header[7] & 0xFF) << 24);
                if (ver < 1 || ver > 10) {
                    call.reject("نسخه فایل GGUF پشتیبانی نمی‌شود.");
                    return;
                }

                try (FileOutputStream fos = new FileOutputStream(part)) {
                    fos.write(header, 0, hdrRead);
                    byte[] buf = new byte[65536];
                    int n;
                    while ((n = in.read(buf)) != -1) {
                        fos.write(buf, 0, n);
                    }
                    fos.flush();
                }

                if (dest.exists()) dest.delete();
                if (!part.renameTo(dest)) {
                    throw new Exception("ذخیره فایل در پوشه داخلی برنامه ناموفق بود.");
                }

                JSObject out = new JSObject();
                out.put("filename", safeName);
                out.put("filePath", dest.getAbsolutePath());
                out.put("fileSize", dest.length());
                out.put("verifiedGguf", true);
                out.put("ggufVersion", ver);
                call.resolve(out);
            } catch (Exception e) {
                if (part.exists()) part.delete();
                call.reject(e.getMessage() != null ? e.getMessage() : "خطا در کپی فایل GGUF");
            }
        });
    }

    @PluginMethod
    public void loadModel(PluginCall call) {
        if (!nativeLibLoaded) {
            call.reject("موتور بومی llama.cpp در این نسخه بارگذاری نشده است.");
            return;
        }
        String filePath = call.getString("filePath", "");
        int contextSize = call.getInt("contextSize", 4096);
        int threads = call.getInt("threads", 4);
        boolean useGpu = call.getBoolean("useGpu", false);

        if (filePath == null || filePath.isEmpty()) {
            call.reject("مسیر فایل مدل نامعتبر است.");
            return;
        }
        File target = new File(filePath);
        if (!target.exists() || !target.isFile()) {
            call.reject("فایل مدل در حافظه گوشی پیدا نشد.");
            return;
        }

        inferenceExecutor.execute(() -> {
            try {
                globalEmergencyStop.set(false);
                int safeThreads = Math.max(1, Math.min(threads, Math.max(1, Runtime.getRuntime().availableProcessors() - 1)));
                int safeCtx = contextSize;

                ActivityManager am = (ActivityManager) getContext().getSystemService(Context.ACTIVITY_SERVICE);
                ActivityManager.MemoryInfo mi = new ActivityManager.MemoryInfo();
                if (am != null) {
                    am.getMemoryInfo(mi);
                    if (mi.lowMemory || mi.availMem < 320L * 1024L * 1024L) {
                        call.reject("هشدار کمبود شدید حافظه رم (OOM): سیستم‌عامل در وضعیت کمبود رم است. برنامه‌های پس‌زمینه را ببندید.");
                        return;
                    }
                    long minModelMemBytes = (long) (target.length() * 0.85) + (280L * 1024L * 1024L);
                    if (mi.availMem < minModelMemBytes) {
                        call.reject("رم آزاد گوشی برای اجرای ایمن این مدل کافی نیست. لطفاً مدل سبک‌تر یا نسخه Q3/Q2 انتخاب کنید.");
                        return;
                    }
                    if (mi.availMem < (2200L * 1024L * 1024L) && safeCtx > 2048) {
                        safeCtx = 2048;
                    }
                }

                boolean ok = nativeLoadModel(filePath, safeCtx, safeThreads, useGpu);
                if (!ok) {
                    call.reject("بارگذاری مدل GGUF در حافظه ناموفق بود (ممکن است رم آزاد گوشی کافی نباشد).");
                    return;
                }
                int appliedCtx = nativeGetAppliedContextSize();
                JSObject out = new JSObject();
                out.put("loaded", true);
                out.put("modelName", target.getName());
                out.put("nCtx", appliedCtx > 0 ? appliedCtx : safeCtx);
                out.put("appliedThreads", safeThreads);
                out.put("nLayer", nativeGetModelNLayer());
                out.put("vocabSize", nativeGetVocabSize());
                call.resolve(out);
            } catch (Throwable t) {
                call.reject("خطا در موتور بومی: " + t.getMessage());
            }
        });
    }

    @PluginMethod
    public void unloadModel(PluginCall call) {
        stopFlag.set(true);
        if (nativeLibLoaded) {
            nativeStopGeneration();
        }
        inferenceExecutor.execute(() -> {
            if (nativeLibLoaded) {
                nativeUnloadModel();
            }
            call.resolve();
        });
    }

    @PluginMethod
    public void stopGeneration(PluginCall call) {
        stopFlag.set(true);
        if (nativeLibLoaded) {
            nativeStopGeneration();
        }
        call.resolve();
    }

    @PluginMethod
    public void generateChat(PluginCall call) {
        if (!nativeLibLoaded) {
            call.reject("موتور بومی llama.cpp فعال نیست.");
            return;
        }
        if (isGenerating.get()) {
            call.reject("یک درخواست تولید متن هم‌اکنون در حال اجراست.");
            return;
        }

        JSArray messagesArr = call.getArray("messages");
        if (messagesArr == null || messagesArr.length() == 0) {
            call.reject("پیامی برای پردازش ارسال نشده است.");
            return;
        }

        int maxTokens = call.getInt("maxTokens", 1024);
        double tempD = call.getDouble("temperature", 0.7);
        double topPD = call.getDouble("topP", 0.9);
        double repeatD = call.getDouble("repeatPenalty", 1.1);

        int count = messagesArr.length();
        String[] roles = new String[count];
        String[] contents = new String[count];
        for (int i = 0; i < count; i++) {
            try {
                org.json.JSONObject obj = messagesArr.getJSONObject(i);
                roles[i] = obj.optString("role", "user");
                contents[i] = obj.optString("content", "");
            } catch (Exception e) {
                roles[i] = "user";
                contents[i] = "";
            }
        }

        stopFlag.set(false);
        globalEmergencyStop.set(false);
        isGenerating.set(true);

        inferenceExecutor.execute(() -> {
            try {
                int generatedCount = nativeGenerateChat(
                    roles,
                    contents,
                    maxTokens,
                    (float) tempD,
                    (float) topPD,
                    (float) repeatD,
                    utf8Bytes -> {
                        if (globalEmergencyStop.get() && !stopFlag.get()) {
                            stopFlag.set(true);
                            nativeStopGeneration();
                            return;
                        }
                        if (utf8Bytes == null || utf8Bytes.length == 0) return;
                        String piece = new String(utf8Bytes, StandardCharsets.UTF_8);
                        JSObject ev = new JSObject();
                        ev.put("token", piece);
                        notifyListeners("token", ev);
                    }
                );

                boolean stoppedByUser = stopFlag.get();
                if (generatedCount < 0) {
                    String errMsg = "خطای موتور بومی در پردازش پیام (کد " + generatedCount + ")";
                    JSObject errEv = new JSObject();
                    errEv.put("message", errMsg);
                    notifyListeners("generationError", errEv);
                    call.reject(errMsg);
                    return;
                }

                JSObject doneEv = new JSObject();
                doneEv.put("generatedTokens", generatedCount);
                doneEv.put("stoppedByUser", stoppedByUser);
                notifyListeners("generationDone", doneEv);

                JSObject res = new JSObject();
                res.put("completed", true);
                res.put("generatedTokens", generatedCount);
                res.put("stoppedByUser", stoppedByUser);
                call.resolve(res);
            } catch (Throwable t) {
                JSObject errEv = new JSObject();
                errEv.put("message", t.getMessage() != null ? t.getMessage() : "خطای اجرای مدل");
                notifyListeners("generationError", errEv);
                call.reject(t.getMessage());
            } finally {
                isGenerating.set(false);
            }
        });
    }

    @PluginMethod
    public void supportsVision(PluginCall call) {
        boolean supported = false;
        if (nativeLibLoaded) {
            try {
                supported = nativeSupportsVision();
            } catch (Throwable ignored) {
                supported = false;
            }
        }
        JSObject out = new JSObject();
        out.put("supported", supported);
        call.resolve(out);
    }

    @PluginMethod
    public void loadVisionModel(PluginCall call) {
        if (!nativeLibLoaded) {
            call.reject("موتور بومی llama.cpp/mtmd در این نسخه بارگذاری نشده است.");
            return;
        }
        String modelPath = call.getString("modelPath", "");
        String mmprojPath = call.getString("mmprojPath", "");
        int contextSize = call.getInt("contextSize", 2048);
        int threads = call.getInt("threads", 4);

        if (modelPath == null || modelPath.isEmpty() || mmprojPath == null || mmprojPath.isEmpty()) {
            call.reject("مسیر فایل مدل بینایی یا پروجکتور mmproj.gguf نامعتبر است.");
            return;
        }
        File modelFile = new File(modelPath);
        File mmprojFile = new File(mmprojPath);
        if (!modelFile.isFile() || !mmprojFile.isFile()) {
            call.reject("فایل مدل بینایی یا mmproj.gguf روی حافظه گوشی پیدا نشد.");
            return;
        }

        inferenceExecutor.execute(() -> {
            try {
                globalEmergencyStop.set(false);
                int safeThreads = Math.max(1, Math.min(threads, Math.max(1, Runtime.getRuntime().availableProcessors() - 1)));
                int safeCtx = Math.max(1024, Math.min(contextSize, 8192));

                ActivityManager am = (ActivityManager) getContext().getSystemService(Context.ACTIVITY_SERVICE);
                ActivityManager.MemoryInfo mi = new ActivityManager.MemoryInfo();
                if (am != null) {
                    am.getMemoryInfo(mi);
                    if (mi.lowMemory || mi.availMem < 380L * 1024L * 1024L) {
                        call.reject("رم آزاد گوشی برای بارگذاری هم‌زمان مدل بینایی و پروجکتور تصویر کافی نیست.");
                        return;
                    }
                    long totalModelBytes = modelFile.length() + mmprojFile.length();
                    long minNeeded = (long) (totalModelBytes * 0.85) + (320L * 1024L * 1024L);
                    if (mi.availMem < minNeeded) {
                        call.reject("رم آزاد گوشی برای اجرای ایمن مدل بینایی کافی نیست. لطفاً مدل سبک‌تر انتخاب کنید.");
                        return;
                    }
                }

                boolean ok = nativeLoadVisionModel(modelPath, mmprojPath, safeCtx, safeThreads);
                if (!ok) {
                    call.reject("بارگذاری مدل بینایی و پروجکتور mmproj در حافظه ناموفق بود.");
                    return;
                }
                int appliedCtx = nativeGetAppliedContextSize();
                JSObject out = new JSObject();
                out.put("loaded", true);
                out.put("supportsVision", nativeSupportsVision());
                out.put("modelName", modelFile.getName());
                out.put("nCtx", appliedCtx > 0 ? appliedCtx : safeCtx);
                out.put("appliedThreads", safeThreads);
                call.resolve(out);
            } catch (Throwable t) {
                call.reject("خطا در موتور بینایی: " + t.getMessage());
            }
        });
    }

    @PluginMethod
    public void generateVisionChat(PluginCall call) {
        if (!nativeLibLoaded) {
            call.reject("موتور بومی بینایی فعال نیست.");
            return;
        }
        if (isGenerating.get()) {
            call.reject("یک درخواست تولید پاسخ هم‌اکنون در حال اجراست.");
            return;
        }

        JSArray messagesArr = call.getArray("messages");
        JSArray imagesArr = call.getArray("imagePaths");
        if (messagesArr == null || messagesArr.length() == 0) {
            call.reject("پیامی برای تحلیل تصویر ارسال نشده است.");
            return;
        }

        int maxTokens = call.getInt("maxTokens", 768);
        double tempD = call.getDouble("temperature", 0.25);
        double topPD = call.getDouble("topP", 0.9);
        double repeatD = call.getDouble("repeatPenalty", 1.1);

        int count = messagesArr.length();
        String[] roles = new String[count];
        String[] contents = new String[count];
        for (int i = 0; i < count; i++) {
            try {
                org.json.JSONObject obj = messagesArr.getJSONObject(i);
                roles[i] = obj.optString("role", "user");
                contents[i] = obj.optString("content", "");
            } catch (Exception e) {
                roles[i] = "user";
                contents[i] = "";
            }
        }

        int imgCount = imagesArr != null ? imagesArr.length() : 0;
        String[] imagePaths = new String[imgCount];
        for (int i = 0; i < imgCount; i++) {
            try {
                imagePaths[i] = imagesArr.getString(i);
            } catch (Exception e) {
                imagePaths[i] = "";
            }
        }

        stopFlag.set(false);
        globalEmergencyStop.set(false);
        isGenerating.set(true);

        inferenceExecutor.execute(() -> {
            try {
                if (!nativeSupportsVision()) {
                    String errMsg = "مدل بینایی (mmproj) در حافظه فعال نیست.";
                    JSObject errEv = new JSObject();
                    errEv.put("message", errMsg);
                    notifyListeners("generationError", errEv);
                    call.reject(errMsg);
                    return;
                }

                int generatedCount = nativeGenerateVisionChat(
                    roles,
                    contents,
                    imagePaths,
                    maxTokens,
                    (float) tempD,
                    (float) topPD,
                    (float) repeatD,
                    utf8Bytes -> {
                        if (globalEmergencyStop.get() && !stopFlag.get()) {
                            stopFlag.set(true);
                            nativeStopGeneration();
                            return;
                        }
                        if (utf8Bytes == null || utf8Bytes.length == 0) return;
                        String piece = new String(utf8Bytes, StandardCharsets.UTF_8);
                        JSObject ev = new JSObject();
                        ev.put("token", piece);
                        notifyListeners("token", ev);
                    }
                );

                boolean stoppedByUser = stopFlag.get();
                if (generatedCount < 0) {
                    String errMsg = "خطای موتور بینایی در پردازش تصویر (کد " + generatedCount + ")";
                    JSObject errEv = new JSObject();
                    errEv.put("message", errMsg);
                    notifyListeners("generationError", errEv);
                    call.reject(errMsg);
                    return;
                }

                JSObject doneEv = new JSObject();
                doneEv.put("generatedTokens", generatedCount);
                doneEv.put("stoppedByUser", stoppedByUser);
                notifyListeners("generationDone", doneEv);

                JSObject res = new JSObject();
                res.put("completed", true);
                res.put("generatedTokens", generatedCount);
                res.put("stoppedByUser", stoppedByUser);
                call.resolve(res);
            } catch (Throwable t) {
                JSObject errEv = new JSObject();
                errEv.put("message", t.getMessage() != null ? t.getMessage() : "خطای اجرای مدل بینایی");
                notifyListeners("generationError", errEv);
                call.reject(t.getMessage());
            } finally {
                isGenerating.set(false);
            }
        });
    }
}
