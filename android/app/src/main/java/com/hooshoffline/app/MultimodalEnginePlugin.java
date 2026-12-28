package com.hooshoffline.app;

import android.app.Activity;
import android.app.ActivityManager;
import android.content.ClipData;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.database.Cursor;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.media.MediaCodec;
import android.media.MediaCodecInfo;
import android.media.MediaFormat;
import android.media.MediaMetadataRetriever;
import android.media.MediaMuxer;
import android.media.MediaScannerConnection;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.os.PowerManager;
import android.os.StatFs;
import android.provider.MediaStore;
import android.provider.OpenableColumns;
import android.util.Base64;
import android.view.Surface;
import androidx.activity.result.ActivityResult;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;
import org.apache.commons.compress.archivers.tar.TarArchiveEntry;
import org.apache.commons.compress.archivers.tar.TarArchiveInputStream;
import org.apache.commons.compress.compressors.bzip2.BZip2CompressorInputStream;

@CapacitorPlugin(name = "MultimodalEngine")
public class MultimodalEnginePlugin extends Plugin {
    private static class DownloadControl {
        final AtomicBoolean cancelled = new AtomicBoolean(false);
        final AtomicBoolean keepPartial = new AtomicBoolean(false);
    }

    private final ExecutorService downloadExecutor = Executors.newCachedThreadPool();
    private final ExecutorService mediaExecutor = Executors.newSingleThreadExecutor();
    private final ExecutorService audioExecutor = Executors.newSingleThreadExecutor();
    private final Map<String, DownloadControl> activeDownloads = new ConcurrentHashMap<>();

    private final SdEngineBridge sdBridge = new SdEngineBridge();
    private final SherpaEngineBridge sherpaBridge = new SherpaEngineBridge();
    private final AtomicBoolean sdCancelled = new AtomicBoolean(false);
    private String loadedSdModelPath = "";

    private File getHooshRootDir() {
        File root = new File(getContext().getFilesDir(), "HooshOffline");
        if (!root.exists()) root.mkdirs();
        return root;
    }

    private File getEnginesRootDir() {
        File root = new File(getHooshRootDir(), "engines");
        if (!root.exists()) root.mkdirs();
        return root;
    }

    private File getMediaRootDir(String subdir) {
        File root = new File(new File(getHooshRootDir(), "media"), subdir);
        if (!root.exists()) root.mkdirs();
        return root;
    }

    private File getAttachmentsRootDir() {
        File root = new File(getHooshRootDir(), "attachments");
        if (!root.exists()) root.mkdirs();
        return root;
    }

    private String sanitizeSegment(String value, String fallback) {
        if (value == null || value.trim().isEmpty()) return fallback;
        String clean = value.trim().replaceAll("[^A-Za-z0-9._-]", "_");
        return clean.isEmpty() ? fallback : clean;
    }

    private File resolveManagedDir(String path) throws Exception {
        File root = getHooshRootDir().getCanonicalFile();
        File target = new File(path).getCanonicalFile();
        if (!target.getPath().equals(root.getPath()) && !target.getPath().startsWith(root.getPath() + File.separator)) {
            throw new SecurityException("مسیر خارج از فضای اختصاصی HooshOffline مجاز نیست.");
        }
        return target;
    }

    private String toShareableContentUrl(File file) {
        try {
            Uri uri = FileProvider.getUriForFile(
                getContext(),
                getContext().getPackageName() + ".fileprovider",
                file
            );
            return uri.toString();
        } catch (Throwable ignored) {
            return Uri.fromFile(file).toString();
        }
    }

    @Override
    protected void handleOnDestroy() {
        super.handleOnDestroy();
        sdBridge.unloadModel();
        sherpaBridge.releaseAll();
    }

    @PluginMethod
    public void getEngineCapabilities(PluginCall call) {
        JSObject out = new JSObject();
        out.put("sdNativeReady", SdEngineBridge.isNativeReady());
        out.put("sherpaNativeReady", SherpaEngineBridge.isNativeReady());
        out.put("androidSdkInt", Build.VERSION.SDK_INT);
        out.put("enginesRootDir", getEnginesRootDir().getAbsolutePath());
        out.put("mediaRootDir", new File(getHooshRootDir(), "media").getAbsolutePath());
        call.resolve(out);
    }

    // ========================
    // 1. Standalone Artifact Downloader, Resumer, Verifier & Tar.Bz2 Extractor
    // ========================

    @PluginMethod
    public void downloadArtifact(PluginCall call) {
        String downloadId = call.getString("downloadId");
        String urlStr = call.getString("url");
        String engineId = sanitizeSegment(call.getString("engineId"), "misc");
        String modelId = sanitizeSegment(call.getString("modelId"), "default");
        String relativePath = call.getString("relativePath", "artifact.bin");
        long expectedSize = call.getLong("expectedSize", 0L);
        boolean extractTarBz2 = call.getBoolean("extractArchive", false);

        if (downloadId == null || urlStr == null || !urlStr.startsWith("https://")) {
            call.reject("آدرس دانلود یا شناسه نامعتبر است.");
            return;
        }

        DownloadControl control = new DownloadControl();
        activeDownloads.put(downloadId, control);

        downloadExecutor.execute(() -> {
            HttpURLConnection conn = null;
            PowerManager.WakeLock wakeLock = null;
            File modelDir = new File(new File(getEnginesRootDir(), engineId), modelId);
            if (!modelDir.exists()) modelDir.mkdirs();

            String safeName = sanitizeSegment(new File(relativePath).getName(), "artifact.bin");
            File destDir = modelDir;
            if (relativePath.contains("/")) {
                String parentRel = relativePath.substring(0, relativePath.lastIndexOf('/'));
                String safeSub = sanitizeSegment(parentRel.replace('/', '_'), "sub");
                destDir = new File(modelDir, safeSub);
                if (!destDir.exists()) destDir.mkdirs();
            }

            File finalFile = new File(destDir, safeName);
            File partFile = new File(destDir, safeName + ".part");

            try {
                long existingPart = (partFile.exists() && partFile.isFile()) ? partFile.length() : 0L;
                if (expectedSize > 0) {
                    StatFs sf = new StatFs(modelDir.getAbsolutePath());
                    long free = sf.getAvailableBytes();
                    long needed = Math.max(0L, expectedSize - existingPart) + (extractTarBz2 ? expectedSize * 2L : 100L * 1024L * 1024L);
                    if (free < needed) {
                        throw new Exception("فضای خالی حافظه گوشی برای دانلود و استخراج این ماژول کافی نیست.");
                    }
                }

                try {
                    PowerManager pm = (PowerManager) getContext().getSystemService(Context.POWER_SERVICE);
                    if (pm != null) {
                        wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "HooshOffline:EngineArtifact");
                        wakeLock.acquire(60 * 60 * 1000L);
                    }
                } catch (Exception ignored) {
                }

                long existingOffset = (partFile.exists() && partFile.isFile()) ? partFile.length() : 0L;
                boolean requireGguf = safeName.toLowerCase().endsWith(".gguf");
                if (existingOffset >= 4 && requireGguf) {
                    byte[] magic = new byte[4];
                    try (FileInputStream fis = new FileInputStream(partFile)) {
                        if (fis.read(magic) < 4 || magic[0] != 'G' || magic[1] != 'G' || magic[2] != 'U' || magic[3] != 'F') {
                            partFile.delete();
                            existingOffset = 0L;
                        }
                    }
                }

                String currentUrl = urlStr;
                int redirects = 0;
                int code = 0;
                while (redirects < 6) {
                    URL url = new URL(currentUrl);
                    conn = (HttpURLConnection) url.openConnection();
                    conn.setInstanceFollowRedirects(false);
                    conn.setConnectTimeout(20000);
                    conn.setReadTimeout(35000);
                    conn.setRequestProperty("User-Agent", "HooshOffline-Android/1.0");
                    if (existingOffset > 0) {
                        conn.setRequestProperty("Range", "bytes=" + existingOffset + "-");
                    }
                    code = conn.getResponseCode();
                    if (code == HttpURLConnection.HTTP_MOVED_PERM || code == HttpURLConnection.HTTP_MOVED_TEMP || code == 307 || code == 308) {
                        String loc = conn.getHeaderField("Location");
                        conn.disconnect();
                        if (loc == null || loc.isEmpty()) throw new Exception("مسیر ریدایرکت نامعتبر است.");
                        currentUrl = new URL(url, loc).toString();
                        redirects++;
                        continue;
                    }
                    if (code == 416 && existingOffset > 0) {
                        conn.disconnect();
                        partFile.delete();
                        existingOffset = 0L;
                        redirects++;
                        continue;
                    }
                    if (code < 200 || code >= 300) {
                        throw new Exception("خطای سرور دانلود (کد " + code + ")");
                    }
                    break;
                }

                if (conn == null) throw new Exception("اتصال دانلود برقرار نشد.");
                boolean append = (code == HttpURLConnection.HTTP_PARTIAL) && existingOffset > 0;
                if (!append) existingOffset = 0L;

                long contentLength = conn.getContentLengthLong();
                long totalBytes = contentLength > 0 ? (append ? existingOffset + contentLength : contentLength) : expectedSize;

                try (InputStream in = new BufferedInputStream(conn.getInputStream(), 65536);
                     FileOutputStream fos = new FileOutputStream(partFile, append)) {
                    byte[] buf = new byte[65536];
                    int n;
                    long received = existingOffset;
                    boolean magicChecked = !requireGguf || append;
                    long lastEmit = System.currentTimeMillis();
                    long bytesSince = 0;

                    while ((n = in.read(buf)) != -1) {
                        if (control.cancelled.get()) {
                            fos.flush();
                            fos.close();
                            if (!control.keepPartial.get() && partFile.exists()) partFile.delete();
                            call.reject("CANCELLED");
                            return;
                        }
                        if (!magicChecked && received == 0 && n >= 4) {
                            magicChecked = true;
                            if (buf[0] != 'G' || buf[1] != 'G' || buf[2] != 'U' || buf[3] != 'F') {
                                throw new Exception("سربرگ فایل با استاندارد GGUF همخوانی ندارد.");
                            }
                        }
                        fos.write(buf, 0, n);
                        received += n;
                        bytesSince += n;

                        long now = System.currentTimeMillis();
                        if (now - lastEmit >= 250) {
                            double sec = Math.max(0.1, (now - lastEmit) / 1000.0);
                            JSObject ev = new JSObject();
                            ev.put("downloadId", downloadId);
                            ev.put("receivedBytes", received);
                            ev.put("totalBytes", totalBytes);
                            int pct = totalBytes > 0 ? (int) Math.min(99, Math.round((received * 100.0) / totalBytes)) : 50;
                            ev.put("progress", pct);
                            ev.put("speedBytesPerSec", Math.round(bytesSince / sec));
                            notifyListeners("artifactDownloadProgress", ev);
                            lastEmit = now;
                            bytesSince = 0;
                        }
                    }
                    fos.flush();
                    if (received <= 0 || (totalBytes > 0 && received < totalBytes * 0.98)) {
                        throw new Exception("دانلود فایل ناقص متوقف شد.");
                    }
                }

                if (finalFile.exists()) finalFile.delete();
                if (!partFile.renameTo(finalFile)) {
                    throw new Exception("خطا در ذخیره فایل نهایی روی حافظه گوشی.");
                }

                JSObject out = new JSObject();
                out.put("filePath", finalFile.getAbsolutePath());
                out.put("modelDir", modelDir.getAbsolutePath());
                out.put("fileSize", finalFile.length());
                out.put("verified", verifySingleArtifactFile(finalFile));

                if (extractTarBz2 || safeName.toLowerCase().endsWith(".tar.bz2")) {
                    JSObject extracted = extractTarBz2ToDirectory(finalFile, modelDir);
                    out.put("extractedDir", modelDir.getAbsolutePath());
                    out.put("discovered", extracted);
                    finalFile.delete(); // Free compressed archive space after verified extraction
                }

                JSObject doneEv = new JSObject();
                doneEv.put("downloadId", downloadId);
                doneEv.put("receivedBytes", out.getLong("fileSize"));
                doneEv.put("totalBytes", out.getLong("fileSize"));
                doneEv.put("progress", 100);
                doneEv.put("speedBytesPerSec", 0);
                notifyListeners("artifactDownloadProgress", doneEv);

                call.resolve(out);
            } catch (Exception e) {
                if (!control.keepPartial.get() && partFile.exists()) partFile.delete();
                if (!"CANCELLED".equals(e.getMessage())) {
                    call.reject(e.getMessage() != null ? e.getMessage() : "خطا در دانلود ماژول");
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
    public void cancelArtifactDownload(PluginCall call) {
        String downloadId = call.getString("downloadId");
        boolean keepPartial = call.getBoolean("keepPartial", true);
        if (downloadId != null) {
            DownloadControl c = activeDownloads.get(downloadId);
            if (c != null) {
                c.keepPartial.set(keepPartial);
                c.cancelled.set(true);
            }
        }
        call.resolve();
    }

    @PluginMethod
    public void verifyEngineModelBundle(PluginCall call) {
        String modelDirPath = call.getString("modelDir", "");
        JSArray requiredNames = call.getArray("requiredFiles");
        boolean valid = false;
        JSObject discovered = new JSObject();

        if (modelDirPath != null && !modelDirPath.isEmpty()) {
            File dir = new File(modelDirPath);
            if (dir.exists() && dir.isDirectory()) {
                discovered = scanBundleDirectory(dir);
                valid = true;
                if (requiredNames != null) {
                    for (int i = 0; i < requiredNames.length(); i++) {
                        try {
                            String rel = requiredNames.getString(i);
                            File f = findFileRecursive(dir, rel);
                            if (f == null || !f.exists() || f.length() == 0 || !verifySingleArtifactFile(f)) {
                                valid = false;
                                break;
                            }
                        } catch (Exception e) {
                            valid = false;
                            break;
                        }
                    }
                }
            }
        }

        JSObject out = new JSObject();
        out.put("valid", valid);
        out.put("discovered", discovered);
        call.resolve(out);
    }

    @PluginMethod
    public void deleteEngineModelDir(PluginCall call) {
        String dirPath = call.getString("dirPath", "");
        boolean deleted = false;
        if (dirPath != null && !dirPath.isEmpty()) {
            try {
                File target = resolveManagedDir(dirPath);
                deleted = deleteRecursive(target);
            } catch (Exception e) {
                call.reject(e.getMessage());
                return;
            }
        }
        JSObject out = new JSObject();
        out.put("deleted", deleted);
        call.resolve(out);
    }

    private boolean verifySingleArtifactFile(File f) {
        if (f == null || !f.exists() || !f.isFile() || f.length() == 0) return false;
        String lower = f.getName().toLowerCase();
        if (lower.endsWith(".gguf")) {
            byte[] hdr = new byte[4];
            try (FileInputStream fis = new FileInputStream(f)) {
                return fis.read(hdr) == 4 && hdr[0] == 'G' && hdr[1] == 'G' && hdr[2] == 'U' && hdr[3] == 'F';
            } catch (Exception e) {
                return false;
            }
        }
        if (lower.endsWith(".onnx")) {
            return f.length() > 1024;
        }
        return true;
    }

    private JSObject extractTarBz2ToDirectory(File archiveFile, File destDir) throws Exception {
        File canonicalDest = destDir.getCanonicalFile();
        try (InputStream fi = new BufferedInputStream(new FileInputStream(archiveFile), 65536);
             BZip2CompressorInputStream bzi = new BZip2CompressorInputStream(fi);
             TarArchiveInputStream tai = new TarArchiveInputStream(bzi)) {
            TarArchiveEntry entry;
            byte[] buf = new byte[32768];
            while ((entry = tai.getNextEntry()) != null) {
                if (entry.isSymbolicLink() || entry.isLink()) continue;
                String name = entry.getName();
                if (name == null || name.trim().isEmpty()) continue;
                File outFile = new File(destDir, name).getCanonicalFile();
                if (!outFile.getPath().startsWith(canonicalDest.getPath() + File.separator)
                    && !outFile.getPath().equals(canonicalDest.getPath())) {
                    throw new SecurityException("مسیر نامعتبر داخل آرشیو (Zip/Tar Slip)");
                }
                if (entry.isDirectory()) {
                    if (!outFile.exists()) outFile.mkdirs();
                } else {
                    File parent = outFile.getParentFile();
                    if (parent != null && !parent.exists()) parent.mkdirs();
                    try (FileOutputStream fos = new FileOutputStream(outFile)) {
                        int n;
                        while ((n = tai.read(buf)) != -1) {
                            fos.write(buf, 0, n);
                        }
                        fos.flush();
                    }
                }
            }
        }
        return scanBundleDirectory(destDir);
    }

    private JSObject scanBundleDirectory(File dir) {
        JSObject out = new JSObject();
        List<File> files = new ArrayList<>();
        collectFiles(dir, files, 0);
        for (File f : files) {
            String n = f.getName().toLowerCase();
            if (f.isDirectory()) {
                if ("espeak-ng-data".equals(n)) {
                    out.put("espeakDataDir", f.getAbsolutePath());
                }
                continue;
            }
            if (n.endsWith(".onnx")) {
                if (n.contains("encoder")) out.put("encoderPath", f.getAbsolutePath());
                else if (n.contains("decoder")) out.put("decoderPath", f.getAbsolutePath());
                else out.put("onnxModelPath", f.getAbsolutePath());
            } else if (n.endsWith("tokens.txt")) {
                out.put("tokensPath", f.getAbsolutePath());
            } else if ("voices.bin".equals(n)) {
                out.put("voicesPath", f.getAbsolutePath());
            } else if ("lexicon.txt".equals(n)) {
                out.put("lexiconPath", f.getAbsolutePath());
            } else if (n.endsWith(".gguf")) {
                if (n.contains("mmproj")) out.put("mmprojPath", f.getAbsolutePath());
                else out.put("ggufPath", f.getAbsolutePath());
            }
        }
        return out;
    }

    private void collectFiles(File dir, List<File> out, int depth) {
        if (depth > 5 || dir == null || !dir.isDirectory()) return;
        File[] children = dir.listFiles();
        if (children == null) return;
        for (File c : children) {
            out.add(c);
            if (c.isDirectory()) collectFiles(c, out, depth + 1);
        }
    }

    private File findFileRecursive(File dir, String targetName) {
        if (dir == null || !dir.isDirectory()) return null;
        File direct = new File(dir, targetName);
        if (direct.exists()) return direct;
        List<File> all = new ArrayList<>();
        collectFiles(dir, all, 0);
        String base = new File(targetName).getName();
        for (File f : all) {
            if (f.getName().equals(base)) return f;
        }
        return null;
    }

    private boolean deleteRecursive(File f) {
        if (f == null || !f.exists()) return false;
        if (f.isDirectory()) {
            File[] children = f.listFiles();
            if (children != null) {
                for (File c : children) deleteRecursive(c);
            }
        }
        return f.delete();
    }

    // ========================
    // 2. Real Stable Diffusion (libsd_jni.so) Image & Keyframe+MediaCodec MP4 Video
    // ========================

    @PluginMethod
    public void generateDiffusionImage(PluginCall call) {
        if (!SdEngineBridge.isNativeReady()) {
            call.reject("موتور بومی Stable Diffusion در این نسخه بارگذاری نشده است.");
            return;
        }
        String modelPath = call.getString("modelPath", "");
        String vaePath = call.getString("vaePath", "");
        String prompt = call.getString("prompt", "");
        String negPrompt = call.getString("negativePrompt", "");
        String initImagePath = call.getString("initImagePath", "");
        float strength = call.getFloat("strength", 0.65f);
        int width = call.getInt("width", 512);
        int height = call.getInt("height", 512);
        int steps = call.getInt("steps", 16);
        float cfgScale = call.getFloat("cfgScale", 7.0f);
        int seed = call.getInt("seed", -1);
        String sampler = call.getString("sampler", "euler");
        int threads = call.getInt("threads", 4);

        if (modelPath == null || modelPath.isEmpty() || !new File(modelPath).isFile()) {
            call.reject("فایل مدل Stable Diffusion GGUF روی دستگاه پیدا نشد.");
            return;
        }
        if (prompt == null || prompt.trim().isEmpty()) {
            call.reject("متن پرامپت برای تولید تصویر خالی است.");
            return;
        }

        sdCancelled.set(false);
        mediaExecutor.execute(() -> {
            try {
                File modelFile = new File(modelPath);
                ActivityManager am = (ActivityManager) getContext().getSystemService(Context.ACTIVITY_SERVICE);
                ActivityManager.MemoryInfo mi = new ActivityManager.MemoryInfo();
                if (am != null) {
                    am.getMemoryInfo(mi);
                    long needed = (long) (modelFile.length() * 1.15) + (380L * 1024L * 1024L);
                    if (mi.lowMemory || mi.availMem < needed) {
                        call.reject("رم آزاد گوشی برای اجرای هم‌زمان موتور تصویرسازی کافی نیست. مدل LLM فعال را تخلیه کنید یا برنامه‌های پس‌زمینه را ببندید.");
                        return;
                    }
                }

                if (!modelPath.equals(loadedSdModelPath)) {
                    boolean initOk = sdBridge.initModel(modelPath, vaePath, threads);
                    if (!initOk) {
                        call.reject("بارگذاری مدل تصویرسازی ناموفق بود: " + sdBridge.getLastError());
                        return;
                    }
                    loadedSdModelPath = modelPath;
                }

                File outPng = new File(getMediaRootDir("images"), "hoosh_img_" + System.currentTimeMillis() + ".png");
                int usedSeed = seed >= 0 ? seed : (int) (System.currentTimeMillis() & 0x7FFFFFFF);
                int clampedW = Math.max(256, Math.min((width / 64) * 64, 768));
                int clampedH = Math.max(256, Math.min((height / 64) * 64, 768));

                boolean ok = sdBridge.generateImage(
                    prompt.trim(),
                    negPrompt,
                    initImagePath,
                    strength,
                    clampedW,
                    clampedH,
                    steps,
                    cfgScale,
                    usedSeed,
                    sampler,
                    outPng.getAbsolutePath(),
                    (stage, completed, total) -> {
                        JSObject ev = new JSObject();
                        ev.put("stage", stage);
                        ev.put("completed", completed);
                        ev.put("total", total);
                        int pct = total > 0 ? (int) Math.min(99, Math.round((completed * 100.0) / total)) : 10;
                        ev.put("percent", pct);
                        notifyListeners("sdProgress", ev);
                    }
                );

                if (sdCancelled.get()) {
                    if (outPng.exists()) outPng.delete();
                    call.reject("CANCELLED");
                    return;
                }
                if (!ok || !outPng.isFile()) {
                    call.reject("تولید تصویر توسط موتور Stable Diffusion ناموفق بود: " + sdBridge.getLastError());
                    return;
                }

                byte[] pngBytes = readFileBytesLimited(outPng, 8 * 1024 * 1024);
                JSObject res = new JSObject();
                res.put("filePath", outPng.getAbsolutePath());
                res.put("webUrl", toShareableContentUrl(outPng));
                res.put("width", clampedW);
                res.put("height", clampedH);
                res.put("seed", usedSeed);
                if (pngBytes != null) {
                    res.put("imageBase64", Base64.encodeToString(pngBytes, Base64.NO_WRAP));
                }
                call.resolve(res);
            } catch (Throwable t) {
                call.reject("خطای موتور تصویرسازی: " + t.getMessage());
            }
        });
    }

    @PluginMethod
    public void readManagedFileBase64(PluginCall call) {
        String filePath = call.getString("filePath", "");
        int maxBytes = Math.min(32 * 1024 * 1024, Math.max(1024, call.getInt("maxBytes", 20 * 1024 * 1024)));
        downloadExecutor.execute(() -> {
            try {
                File f = resolveManagedDir(filePath);
                if (!f.isFile()) {
                    call.reject("فایل یافت نشد.");
                    return;
                }
                byte[] bytes = readFileBytesLimited(f, maxBytes);
                if (bytes == null) {
                    call.reject("خواندن فایل ناموفق بود.");
                    return;
                }
                JSObject res = new JSObject();
                res.put("base64", Base64.encodeToString(bytes, Base64.NO_WRAP));
                res.put("sizeBytes", f.length());
                call.resolve(res);
            } catch (Throwable t) {
                call.reject(t.getMessage());
            }
        });
    }

    @PluginMethod
    public void cancelDiffusion(PluginCall call) {
        sdCancelled.set(true);
        sdBridge.cancel();
        call.resolve();
    }

    @PluginMethod
    public void unloadDiffusionModel(PluginCall call) {
        sdCancelled.set(true);
        mediaExecutor.execute(() -> {
            sdBridge.unloadModel();
            loadedSdModelPath = "";
            call.resolve();
        });
    }

    @PluginMethod
    public void generateDiffusionVideo(PluginCall call) {
        if (!SdEngineBridge.isNativeReady()) {
            call.reject("موتور بومی Stable Diffusion برای رندر فریم‌های ویدیو فعال نیست.");
            return;
        }
        String modelPath = call.getString("modelPath", "");
        String vaePath = call.getString("vaePath", "");
        String prompt = call.getString("prompt", "");
        String negPrompt = call.getString("negativePrompt", "");
        String initImagePath = call.getString("initImagePath", "");
        int width = call.getInt("width", 384);
        int height = call.getInt("height", 384);
        int keyframeCount = Math.max(3, Math.min(call.getInt("keyframes", 4), 8));
        int steps = Math.max(6, Math.min(call.getInt("steps", 12), 25));
        int fps = Math.max(8, Math.min(call.getInt("fps", 16), 24));
        int seed = call.getInt("seed", -1);
        int threads = call.getInt("threads", 4);

        if (modelPath == null || !new File(modelPath).isFile()) {
            call.reject("فایل مدل GGUF برای تولید فریم‌های ویدیو پیدا نشد.");
            return;
        }

        sdCancelled.set(false);
        mediaExecutor.execute(() -> {
            List<File> tempFrames = new ArrayList<>();
            try {
                if (!modelPath.equals(loadedSdModelPath)) {
                    boolean initOk = sdBridge.initModel(modelPath, vaePath, threads);
                    if (!initOk) {
                        call.reject("بارگذاری مدل ویدیوی دیفیوژن ناموفق بود: " + sdBridge.getLastError());
                        return;
                    }
                    loadedSdModelPath = modelPath;
                }

                int usedSeed = seed >= 0 ? seed : (int) (System.currentTimeMillis() & 0x7FFFFFFF);
                int clampedW = Math.max(256, Math.min((width / 64) * 64, 512));
                int clampedH = Math.max(256, Math.min((height / 64) * 64, 512));

                String prevFramePath = (initImagePath != null && new File(initImagePath).isFile()) ? initImagePath : "";
                File tmpDir = new File(getContext().getCacheDir(), "sd_vid_frames");
                if (!tmpDir.exists()) tmpDir.mkdirs();

                for (int k = 0; k < keyframeCount; k++) {
                    if (sdCancelled.get()) {
                        call.reject("CANCELLED");
                        return;
                    }
                    File kf = new File(tmpDir, "kf_" + System.currentTimeMillis() + "_" + k + ".png");
                    final int kfIdx = k;
                    float strength = (k == 0 && prevFramePath.isEmpty()) ? 0.75f : 0.36f;

                    boolean ok = sdBridge.generateImage(
                        prompt,
                        negPrompt,
                        prevFramePath,
                        strength,
                        clampedW,
                        clampedH,
                        steps,
                        7.0f,
                        usedSeed + k * 7,
                        "euler",
                        kf.getAbsolutePath(),
                        (stage, completed, total) -> {
                            JSObject ev = new JSObject();
                            ev.put("stage", "فریم " + (kfIdx + 1) + " از " + keyframeCount);
                            double basePct = (kfIdx * 85.0) / keyframeCount;
                            double stepPct = total > 0 ? ((completed * 85.0) / (total * keyframeCount)) : 0;
                            ev.put("percent", (int) Math.min(88, Math.round(basePct + stepPct)));
                            notifyListeners("sdProgress", ev);
                        }
                    );
                    if (!ok || !kf.isFile()) {
                        throw new Exception("خطا در تولید فریم کلیدی " + (k + 1) + ": " + sdBridge.getLastError());
                    }
                    tempFrames.add(kf);
                    prevFramePath = kf.getAbsolutePath();
                }

                JSObject encEv = new JSObject();
                encEv.put("stage", "رمزگذاری H.264 MP4 با MediaCodec");
                encEv.put("percent", 92);
                notifyListeners("sdProgress", encEv);

                File outMp4 = new File(getMediaRootDir("videos"), "hoosh_vid_" + System.currentTimeMillis() + ".mp4");
                encodePngSequenceToMp4(tempFrames, outMp4, clampedW, clampedH, fps);

                JSObject res = new JSObject();
                res.put("filePath", outMp4.getAbsolutePath());
                res.put("webUrl", toShareableContentUrl(outMp4));
                res.put("width", clampedW);
                res.put("height", clampedH);
                res.put("fps", fps);
                res.put("keyframes", keyframeCount);
                res.put("durationSec", (double) keyframeCount * 0.75);
                call.resolve(res);
            } catch (Throwable t) {
                call.reject(t.getMessage() != null ? t.getMessage() : "خطا در تولید ویدیوی آفلاین");
            } finally {
                for (File f : tempFrames) {
                    try {
                        f.delete();
                    } catch (Throwable ignored) {
                    }
                }
            }
        });
    }

    private void encodePngSequenceToMp4(List<File> keyframes, File outMp4, int width, int height, int fps) throws Exception {
        if (keyframes.isEmpty()) throw new IllegalArgumentException("فریمی برای تبدیل به ویدیو موجود نیست.");
        // MediaCodec H.264 requires dimensions divisible by 16 for broad Android chipset compatibility
        int encW = Math.max(256, (width / 16) * 16);
        int encH = Math.max(256, (height / 16) * 16);

        MediaFormat format = MediaFormat.createVideoFormat("video/avc", encW, encH);
        format.setInteger(MediaFormat.KEY_COLOR_FORMAT, MediaCodecInfo.CodecCapabilities.COLOR_FormatSurface);
        format.setInteger(MediaFormat.KEY_BIT_RATE, 2_200_000);
        format.setInteger(MediaFormat.KEY_FRAME_RATE, fps);
        format.setInteger(MediaFormat.KEY_I_FRAME_INTERVAL, 1);

        MediaCodec encoder = MediaCodec.createEncoderByType("video/avc");
        MediaMuxer muxer = null;
        Surface inputSurface = null;
        boolean muxerStarted = false;
        int trackIndex = -1;

        List<Bitmap> bitmaps = new ArrayList<>();
        for (File kf : keyframes) {
            Bitmap raw = BitmapFactory.decodeFile(kf.getAbsolutePath());
            if (raw != null) {
                Bitmap scaled = Bitmap.createScaledBitmap(raw, encW, encH, true);
                if (scaled != raw) raw.recycle();
                bitmaps.add(scaled);
            }
        }
        if (bitmaps.isEmpty()) throw new Exception("رمزگشایی فریم‌های PNG ناموفق بود.");

        try {
            encoder.configure(format, null, null, MediaCodec.CONFIGURE_FLAG_ENCODE);
            inputSurface = encoder.createInputSurface();
            encoder.start();

            muxer = new MediaMuxer(outMp4.getAbsolutePath(), MediaMuxer.OutputFormat.MUXER_OUTPUT_MPEG_4);
            MediaCodec.BufferInfo info = new MediaCodec.BufferInfo();
            Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.FILTER_BITMAP_FLAG);

            // Render ~0.75s smooth crossfade per keyframe transition (~12 frames per transition @ 16fps)
            int stepsPerTransition = Math.max(6, (int) Math.round(fps * 0.75));
            long frameDurationUs = 1_000_000L / fps;
            long ptsUs = 0;

            for (int i = 0; i < bitmaps.size(); i++) {
                Bitmap curr = bitmaps.get(i);
                Bitmap next = (i + 1 < bitmaps.size()) ? bitmaps.get(i + 1) : curr;
                int subFrames = (i + 1 < bitmaps.size()) ? stepsPerTransition : Math.max(4, fps / 2);

                for (int s = 0; s < subFrames; s++) {
                    float alpha = (i + 1 < bitmaps.size()) ? ((float) s / subFrames) : 0f;
                    Canvas canvas = inputSurface.lockCanvas(null);
                    try {
                        paint.setAlpha(255);
                        canvas.drawBitmap(curr, 0f, 0f, paint);
                        if (alpha > 0.01f && next != curr) {
                            paint.setAlpha(Math.min(255, Math.round(alpha * 255f)));
                            canvas.drawBitmap(next, 0f, 0f, paint);
                        }
                    } finally {
                        inputSurface.unlockCanvasAndPost(canvas);
                    }
                    ptsUs += frameDurationUs;

                    while (true) {
                        int outIdx = encoder.dequeueOutputBuffer(info, 5000);
                        if (outIdx == MediaCodec.INFO_TRY_AGAIN_LATER) {
                            break;
                        } else if (outIdx == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED) {
                            if (muxerStarted) throw new RuntimeException("Format changed twice");
                            trackIndex = muxer.addTrack(encoder.getOutputFormat());
                            muxer.start();
                            muxerStarted = true;
                        } else if (outIdx >= 0) {
                            ByteBuffer encodedData = encoder.getOutputBuffer(outIdx);
                            if (encodedData != null && (info.flags & MediaCodec.BUFFER_FLAG_CODEC_CONFIG) == 0 && info.size > 0 && muxerStarted) {
                                encodedData.position(info.offset);
                                encodedData.limit(info.offset + info.size);
                                info.presentationTimeUs = ptsUs;
                                muxer.writeSampleData(trackIndex, encodedData, info);
                            }
                            encoder.releaseOutputBuffer(outIdx, false);
                        }
                    }
                }
            }

            encoder.signalEndOfInputStream();
            while (true) {
                int outIdx = encoder.dequeueOutputBuffer(info, 10000);
                if (outIdx == MediaCodec.INFO_TRY_AGAIN_LATER) break;
                if (outIdx == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED) {
                    if (!muxerStarted) {
                        trackIndex = muxer.addTrack(encoder.getOutputFormat());
                        muxer.start();
                        muxerStarted = true;
                    }
                } else if (outIdx >= 0) {
                    ByteBuffer encodedData = encoder.getOutputBuffer(outIdx);
                    if (encodedData != null && (info.flags & MediaCodec.BUFFER_FLAG_CODEC_CONFIG) == 0 && info.size > 0 && muxerStarted) {
                        encodedData.position(info.offset);
                        encodedData.limit(info.offset + info.size);
                        muxer.writeSampleData(trackIndex, encodedData, info);
                    }
                    encoder.releaseOutputBuffer(outIdx, false);
                    if ((info.flags & MediaCodec.BUFFER_FLAG_END_OF_STREAM) != 0) break;
                }
            }
        } finally {
            for (Bitmap b : bitmaps) b.recycle();
            if (inputSurface != null) inputSurface.release();
            try {
                encoder.stop();
            } catch (Throwable ignored) {
            }
            try {
                encoder.release();
            } catch (Throwable ignored) {
            }
            if (muxer != null) {
                try {
                    if (muxerStarted) muxer.stop();
                } catch (Throwable ignored) {
                }
                try {
                    muxer.release();
                } catch (Throwable ignored) {
                }
            }
        }
    }

    // ========================
    // 3. Real Offline Whisper STT & Persian/English TTS (sherpa-onnx)
    // ========================

    @PluginMethod
    public void transcribeAudioFile(PluginCall call) {
        String audioPath = call.getString("audioPath", "");
        String encoderPath = call.getString("encoderPath", "");
        String decoderPath = call.getString("decoderPath", "");
        String tokensPath = call.getString("tokensPath", "");
        String language = call.getString("language", "fa");
        int threads = call.getInt("threads", 4);

        if (audioPath == null || !new File(audioPath).isFile()) {
            call.reject("فایل صوتی برای تبدیل به متن یافت نشد.");
            return;
        }
        audioExecutor.execute(() -> {
            try {
                SherpaEngineBridge.TranscribeOutput out = sherpaBridge.transcribeFile(
                    new File(audioPath),
                    encoderPath,
                    decoderPath,
                    tokensPath,
                    language,
                    threads
                );
                JSObject res = new JSObject();
                res.put("text", out.text);
                res.put("language", out.language);
                res.put("durationSec", out.durationSec);
                JSArray segArr = new JSArray();
                for (SherpaEngineBridge.SubtitleSegment seg : out.segments) {
                    JSObject s = new JSObject();
                    s.put("startSec", seg.startSec);
                    s.put("endSec", seg.endSec);
                    s.put("text", seg.text);
                    segArr.put(s);
                }
                res.put("segments", segArr);
                call.resolve(res);
            } catch (Throwable t) {
                call.reject(t.getMessage() != null ? t.getMessage() : "خطا در تبدیل گفتار به متن Whisper");
            }
        });
    }

    @PluginMethod
    public void startMicRecording(PluginCall call) {
        audioExecutor.execute(() -> {
            try {
                File outWav = new File(getMediaRootDir("stt"), "mic_" + System.currentTimeMillis() + ".wav");
                sherpaBridge.startMicRecording(getContext(), outWav);
                JSObject res = new JSObject();
                res.put("recording", true);
                res.put("filePath", outWav.getAbsolutePath());
                call.resolve(res);
            } catch (Throwable t) {
                call.reject(t.getMessage() != null ? t.getMessage() : "خطا در شروع ضبط میکروفون");
            }
        });
    }

    @PluginMethod
    public void stopMicRecordingAndTranscribe(PluginCall call) {
        String encoderPath = call.getString("encoderPath", "");
        String decoderPath = call.getString("decoderPath", "");
        String tokensPath = call.getString("tokensPath", "");
        String language = call.getString("language", "fa");
        int threads = call.getInt("threads", 4);

        audioExecutor.execute(() -> {
            try {
                File wavFile = sherpaBridge.stopMicRecording();
                if (wavFile == null || !wavFile.isFile()) {
                    call.reject("فایل ضبط میکروفون یافت نشد.");
                    return;
                }
                JSObject res = new JSObject();
                res.put("audioPath", wavFile.getAbsolutePath());
                res.put("webUrl", toShareableContentUrl(wavFile));

                if (!encoderPath.isEmpty() && !decoderPath.isEmpty() && !tokensPath.isEmpty()) {
                    SherpaEngineBridge.TranscribeOutput out = sherpaBridge.transcribeFile(
                        wavFile, encoderPath, decoderPath, tokensPath, language, threads
                    );
                    res.put("text", out.text);
                    res.put("language", out.language);
                    res.put("durationSec", out.durationSec);
                    JSArray segArr = new JSArray();
                    for (SherpaEngineBridge.SubtitleSegment seg : out.segments) {
                        JSObject s = new JSObject();
                        s.put("startSec", seg.startSec);
                        s.put("endSec", seg.endSec);
                        s.put("text", seg.text);
                        segArr.put(s);
                    }
                    res.put("segments", segArr);
                }
                call.resolve(res);
            } catch (Throwable t) {
                call.reject(t.getMessage() != null ? t.getMessage() : "خطا در توقف ضبط و تبدیل گفتار به متن");
            }
        });
    }

    @PluginMethod
    public void synthesizeSpeech(PluginCall call) {
        String engineKind = call.getString("engineKind", "vits");
        String modelPath = call.getString("modelPath", "");
        String tokensPath = call.getString("tokensPath", "");
        String dataDir = call.getString("dataDir", "");
        String voicesPath = call.getString("voicesPath", "");
        String lexiconPath = call.getString("lexiconPath", "");
        String text = call.getString("text", "");
        int speakerId = call.getInt("speakerId", 0);
        float speed = call.getFloat("speed", 1.0f);
        int threads = call.getInt("threads", 2);

        audioExecutor.execute(() -> {
            try {
                sherpaBridge.initTts(engineKind, modelPath, tokensPath, dataDir, voicesPath, lexiconPath, threads);
                File outWav = new File(getMediaRootDir("tts"), "hoosh_tts_" + System.currentTimeMillis() + ".wav");
                SherpaEngineBridge.TtsOutput ttsOut = sherpaBridge.synthesizeToWav(text, speakerId, speed, outWav);
                byte[] wavBytes = readFileBytesLimited(outWav, 16 * 1024 * 1024);

                JSObject res = new JSObject();
                res.put("filePath", ttsOut.filePath);
                res.put("webUrl", toShareableContentUrl(outWav));
                res.put("sampleRate", ttsOut.sampleRate);
                res.put("durationSec", ttsOut.durationSec);
                res.put("numSpeakers", ttsOut.numSpeakers);
                if (wavBytes != null) {
                    res.put("wavBase64", Base64.encodeToString(wavBytes, Base64.NO_WRAP));
                }
                call.resolve(res);
            } catch (Throwable t) {
                call.reject(t.getMessage() != null ? t.getMessage() : "خطا در تولید صوت آفلاین TTS");
            }
        });
    }

    // ========================
    // 4. Android File Picker (SAF Photo Picker / Documents / Audio / Video)
    // ========================

    @PluginMethod
    public void pickChatAttachments(PluginCall call) {
        String acceptMode = call.getString("mode", "all");
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
        intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);

        if ("image".equals(acceptMode)) {
            intent.setType("image/*");
        } else if ("audio".equals(acceptMode)) {
            intent.setType("audio/*");
        } else {
            intent.setType("*/*");
            intent.putExtra(Intent.EXTRA_MIME_TYPES, new String[]{
                "image/*",
                "audio/*",
                "video/*",
                "application/pdf",
                "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
                "text/*"
            });
        }
        startActivityForResult(call, intent, "handlePickedChatAttachments");
    }

    @ActivityCallback
    private void handlePickedChatAttachments(PluginCall call, ActivityResult result) {
        if (call == null) return;
        if (result.getResultCode() != Activity.RESULT_OK || result.getData() == null) {
            call.reject("CANCELLED");
            return;
        }

        Intent data = result.getData();
        List<Uri> uris = new ArrayList<>();
        if (data.getClipData() != null) {
            ClipData clip = data.getClipData();
            for (int i = 0; i < clip.getItemCount(); i++) {
                Uri u = clip.getItemAt(i).getUri();
                if (u != null) uris.add(u);
            }
        } else if (data.getData() != null) {
            uris.add(data.getData());
        }

        if (uris.isEmpty()) {
            call.reject("CANCELLED");
            return;
        }

        downloadExecutor.execute(() -> {
            ContentResolver cr = getContext().getContentResolver();
            JSArray outFiles = new JSArray();
            JSArray rejected = new JSArray();
            File attachDir = getAttachmentsRootDir();

            for (Uri uri : uris) {
                String displayName = "attachment";
                long reportedSize = -1;
                try (Cursor cursor = cr.query(uri, null, null, null, null)) {
                    if (cursor != null && cursor.moveToFirst()) {
                        int nIdx = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME);
                        int sIdx = cursor.getColumnIndex(OpenableColumns.SIZE);
                        if (nIdx >= 0 && cursor.getString(nIdx) != null) displayName = cursor.getString(nIdx);
                        if (sIdx >= 0 && !cursor.isNull(sIdx)) reportedSize = cursor.getLong(sIdx);
                    }
                } catch (Exception ignored) {
                }

                String mime = cr.getType(uri);
                if (mime == null) mime = guessMimeFromFilename(displayName);
                String kind = classifyAttachmentKind(mime, displayName);
                long limitBytes = maxBytesForKind(kind);

                if (reportedSize > limitBytes) {
                    JSObject rej = new JSObject();
                    rej.put("name", displayName);
                    rej.put("reason", "حجم فایل از حد مجاز (" + (limitBytes / (1024 * 1024)) + " مگابایت) بیشتر است.");
                    rejected.put(rej);
                    continue;
                }
                if ("unsupported".equals(kind)) {
                    JSObject rej = new JSObject();
                    rej.put("name", displayName);
                    rej.put("reason", "فرمت فایل (" + mime + ") پشتیبانی نمی‌شود.");
                    rejected.put(rej);
                    continue;
                }

                String safeName = System.currentTimeMillis() + "_" + sanitizeSegment(displayName, "file.bin");
                File dest = new File(attachDir, safeName);
                long totalCopied = 0;
                boolean tooBig = false;

                try (InputStream in = cr.openInputStream(uri);
                     FileOutputStream fos = new FileOutputStream(dest)) {
                    if (in == null) throw new Exception("خواندن فایل انتخابی ممکن نشد.");
                    byte[] buf = new byte[32768];
                    int n;
                    while ((n = in.read(buf)) != -1) {
                        totalCopied += n;
                        if (totalCopied > limitBytes) {
                            tooBig = true;
                            break;
                        }
                        fos.write(buf, 0, n);
                    }
                    fos.flush();
                } catch (Exception e) {
                    if (dest.exists()) dest.delete();
                    JSObject rej = new JSObject();
                    rej.put("name", displayName);
                    rej.put("reason", e.getMessage());
                    rejected.put(rej);
                    continue;
                }

                if (tooBig) {
                    dest.delete();
                    JSObject rej = new JSObject();
                    rej.put("name", displayName);
                    rej.put("reason", "حجم فایل از حد مجاز بیشتر است.");
                    rejected.put(rej);
                    continue;
                }

                JSObject item = new JSObject();
                item.put("name", displayName);
                item.put("mimeType", mime);
                item.put("kind", kind);
                item.put("sizeBytes", totalCopied);
                item.put("filePath", dest.getAbsolutePath());
                item.put("webUrl", toShareableContentUrl(dest));

                if ("image".equals(kind)) {
                    BitmapFactory.Options opts = new BitmapFactory.Options();
                    opts.inJustDecodeBounds = true;
                    BitmapFactory.decodeFile(dest.getAbsolutePath(), opts);
                    item.put("width", opts.outWidth);
                    item.put("height", opts.outHeight);
                    // Send compressed preview data URL (thumbnail / image base64)
                    if (totalCopied <= 8 * 1024 * 1024) {
                        byte[] imgBytes = readFileBytesLimited(dest, 8 * 1024 * 1024);
                        if (imgBytes != null) {
                            item.put("dataBase64", Base64.encodeToString(imgBytes, Base64.NO_WRAP));
                        }
                    }
                } else if ("audio".equals(kind) || "video".equals(kind)) {
                    MediaMetadataRetriever mmr = new MediaMetadataRetriever();
                    try {
                        mmr.setDataSource(dest.getAbsolutePath());
                        String dur = mmr.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION);
                        if (dur != null) {
                            item.put("durationSec", Long.parseLong(dur) / 1000.0);
                        }
                    } catch (Exception ignored) {
                    } finally {
                        try {
                            mmr.release();
                        } catch (Exception ignored) {
                        }
                    }
                } else if ("text".equals(kind)) {
                    byte[] rawText = readFileBytesLimited(dest, 350 * 1024);
                    if (rawText != null) {
                        item.put("extractedText", new String(rawText, StandardCharsets.UTF_8));
                    }
                } else if ("pdf".equals(kind) || "docx".equals(kind)) {
                    if (totalCopied <= 15 * 1024 * 1024) {
                        byte[] docBytes = readFileBytesLimited(dest, 15 * 1024 * 1024);
                        if (docBytes != null) {
                            item.put("dataBase64", Base64.encodeToString(docBytes, Base64.NO_WRAP));
                        }
                    }
                }
                outFiles.put(item);
            }

            JSObject res = new JSObject();
            res.put("files", outFiles);
            res.put("rejected", rejected);
            call.resolve(res);
        });
    }

    private String guessMimeFromFilename(String name) {
        String lower = name.toLowerCase();
        if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
        if (lower.endsWith(".png")) return "image/png";
        if (lower.endsWith(".webp")) return "image/webp";
        if (lower.endsWith(".mp3")) return "audio/mpeg";
        if (lower.endsWith(".wav")) return "audio/wav";
        if (lower.endsWith(".m4a")) return "audio/mp4";
        if (lower.endsWith(".ogg") || lower.endsWith(".opus")) return "audio/ogg";
        if (lower.endsWith(".mp4")) return "video/mp4";
        if (lower.endsWith(".webm")) return "video/webm";
        if (lower.endsWith(".pdf")) return "application/pdf";
        if (lower.endsWith(".docx")) return "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
        if (lower.endsWith(".txt") || lower.endsWith(".md") || lower.endsWith(".csv") || lower.endsWith(".json")) {
            return "text/plain";
        }
        return "application/octet-stream";
    }

    private String classifyAttachmentKind(String mime, String name) {
        String m = mime.toLowerCase();
        String n = name.toLowerCase();
        if (m.startsWith("image/")) return "image";
        if (m.startsWith("audio/")) return "audio";
        if (m.startsWith("video/")) return "video";
        if ("application/pdf".equals(m) || n.endsWith(".pdf")) return "pdf";
        if (m.contains("wordprocessingml") || n.endsWith(".docx")) return "docx";
        if (m.startsWith("text/") || n.endsWith(".txt") || n.endsWith(".md") || n.endsWith(".csv") || n.endsWith(".json") || n.endsWith(".srt")) {
            return "text";
        }
        return "unsupported";
    }

    private long maxBytesForKind(String kind) {
        switch (kind) {
            case "image":
                return 25L * 1024L * 1024L;
            case "audio":
                return 60L * 1024L * 1024L;
            case "video":
                return 120L * 1024L * 1024L;
            default:
                return 30L * 1024L * 1024L;
        }
    }

    private byte[] readFileBytesLimited(File f, int maxBytes) {
        if (f == null || !f.isFile()) return null;
        try (FileInputStream fis = new FileInputStream(f);
             ByteArrayOutputStream bos = new ByteArrayOutputStream()) {
            byte[] buf = new byte[16384];
            int total = 0;
            int r;
            while ((r = fis.read(buf)) != -1) {
                int take = Math.min(r, maxBytes - total);
                if (take <= 0) break;
                bos.write(buf, 0, take);
                total += take;
            }
            return bos.toByteArray();
        } catch (Exception e) {
            return null;
        }
    }

    // ========================
    // 5. Save to Android Gallery / Storage & Native Share Sheet
    // ========================

    @PluginMethod
    public void saveMediaToGallery(PluginCall call) {
        String filePath = call.getString("filePath", "");
        String dataBase64 = call.getString("dataBase64", "");
        String mediaType = call.getString("mediaType", "image");
        String filename = sanitizeSegment(call.getString("filename"), "hoosh_media");
        String mimeType = call.getString("mimeType", "image/png");

        downloadExecutor.execute(() -> {
            try {
                File sourceFile = (filePath != null && !filePath.isEmpty()) ? new File(filePath) : null;
                if (sourceFile == null || !sourceFile.isFile()) {
                    if (dataBase64 == null || dataBase64.isEmpty()) {
                        call.reject("فایل رسانه برای ذخیره‌سازی پیدا نشد.");
                        return;
                    }
                    String pureB64 = dataBase64.contains(",") ? dataBase64.substring(dataBase64.indexOf(',') + 1) : dataBase64;
                    byte[] raw = Base64.decode(pureB64, Base64.DEFAULT);
                    File tmpDir = getMediaRootDir("exports");
                    sourceFile = new File(tmpDir, filename);
                    try (FileOutputStream fos = new FileOutputStream(sourceFile)) {
                        fos.write(raw);
                    }
                }

                String savedUriOrPath = exportToPublicMediaStore(sourceFile, mediaType, filename, mimeType);
                JSObject res = new JSObject();
                res.put("saved", true);
                res.put("location", savedUriOrPath);
                call.resolve(res);
            } catch (Throwable t) {
                call.reject("خطا در ذخیره در گالری/حافظه: " + t.getMessage());
            }
        });
    }

    private String exportToPublicMediaStore(File src, String mediaType, String displayName, String mimeType) throws Exception {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            ContentValues cv = new ContentValues();
            cv.put(MediaStore.MediaColumns.DISPLAY_NAME, displayName);
            cv.put(MediaStore.MediaColumns.MIME_TYPE, mimeType);
            cv.put(MediaStore.MediaColumns.IS_PENDING, 1);

            Uri collection;
            if ("video".equals(mediaType)) {
                cv.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_MOVIES + "/HooshOffline");
                collection = MediaStore.Video.Media.EXTERNAL_CONTENT_URI;
            } else if ("audio".equals(mediaType) || "music".equals(mediaType) || "tts".equals(mediaType)) {
                cv.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_MUSIC + "/HooshOffline");
                collection = MediaStore.Audio.Media.EXTERNAL_CONTENT_URI;
            } else if ("document".equals(mediaType)) {
                cv.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/HooshOffline");
                collection = MediaStore.Downloads.EXTERNAL_CONTENT_URI;
            } else {
                cv.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_PICTURES + "/HooshOffline");
                collection = MediaStore.Images.Media.EXTERNAL_CONTENT_URI;
            }

            ContentResolver cr = getContext().getContentResolver();
            Uri itemUri = cr.insert(collection, cv);
            if (itemUri == null) throw new Exception("عدم دسترسی به MediaStore سیستم");
            try (InputStream in = new FileInputStream(src);
                 OutputStream out = cr.openOutputStream(itemUri)) {
                if (out == null) throw new Exception("باز کردن جریان خروجی ناموفق بود.");
                byte[] buf = new byte[32768];
                int n;
                while ((n = in.read(buf)) != -1) out.write(buf, 0, n);
            }
            cv.clear();
            cv.put(MediaStore.MediaColumns.IS_PENDING, 0);
            cr.update(itemUri, cv, null, null);
            return itemUri.toString();
        } else {
            File baseDir;
            if ("video".equals(mediaType)) baseDir = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_MOVIES);
            else if ("audio".equals(mediaType) || "music".equals(mediaType) || "tts".equals(mediaType)) {
                baseDir = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_MUSIC);
            } else {
                baseDir = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_PICTURES);
            }
            File appDir = new File(baseDir, "HooshOffline");
            if (!appDir.exists()) appDir.mkdirs();
            File dest = new File(appDir, displayName);
            try (InputStream in = new FileInputStream(src); OutputStream out = new FileOutputStream(dest)) {
                byte[] buf = new byte[32768];
                int n;
                while ((n = in.read(buf)) != -1) out.write(buf, 0, n);
            }
            MediaScannerConnection.scanFile(getContext(), new String[]{dest.getAbsolutePath()}, new String[]{mimeType}, null);
            return dest.getAbsolutePath();
        }
    }

    @PluginMethod
    public void shareMediaFile(PluginCall call) {
        String filePath = call.getString("filePath", "");
        String dataBase64 = call.getString("dataBase64", "");
        String filename = sanitizeSegment(call.getString("filename"), "hoosh_share.bin");
        String mimeType = call.getString("mimeType", "*/*");
        String title = call.getString("title", "اشتراک‌گذاری با هوش آفلاین");

        downloadExecutor.execute(() -> {
            try {
                File shareFile = (filePath != null && !filePath.isEmpty()) ? new File(filePath) : null;
                if (shareFile == null || !shareFile.isFile()) {
                    if (dataBase64 == null || dataBase64.isEmpty()) {
                        call.reject("فایل برای اشتراک‌گذاری یافت نشد.");
                        return;
                    }
                    String pureB64 = dataBase64.contains(",") ? dataBase64.substring(dataBase64.indexOf(',') + 1) : dataBase64;
                    byte[] raw = Base64.decode(pureB64, Base64.DEFAULT);
                    shareFile = new File(getMediaRootDir("exports"), filename);
                    try (FileOutputStream fos = new FileOutputStream(shareFile)) {
                        fos.write(raw);
                    }
                }

                Uri uri = FileProvider.getUriForFile(
                    getContext(),
                    getContext().getPackageName() + ".fileprovider",
                    shareFile
                );
                Intent intent = new Intent(Intent.ACTION_SEND);
                intent.setType(mimeType);
                intent.putExtra(Intent.EXTRA_STREAM, uri);
                intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                Intent chooser = Intent.createChooser(intent, title);
                chooser.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                getActivity().runOnUiThread(() -> getActivity().startActivity(chooser));
                call.resolve();
            } catch (Throwable t) {
                call.reject("خطا در اشتراک‌گذاری فایل: " + t.getMessage());
            }
        });
    }
}
