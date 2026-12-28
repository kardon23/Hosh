package com.hooshoffline.app;

public class SdEngineBridge {
    private static boolean nativeLibLoaded = false;

    static {
        try {
            System.loadLibrary("sd_jni");
            nativeLibLoaded = true;
        } catch (Throwable ignored) {
            nativeLibLoaded = false;
        }
    }

    public interface ProgressCallback {
        void onProgress(String stage, int completed, int total);
    }

    public static boolean isNativeReady() {
        return nativeLibLoaded;
    }

    private native boolean nativeInitModel(String modelPath, String vaePath, int nThreads);
    private native void nativeUnloadModel();
    private native void nativeCancel();
    private native boolean nativeGenerateImage(
        String prompt,
        String negPrompt,
        String initImagePath,
        float strength,
        int width,
        int height,
        int steps,
        float cfgScale,
        int seed,
        String sampler,
        String outPngPath,
        ProgressCallback callback
    );
    private native boolean nativeSupportsVideo();
    private native String nativeGetLastError();

    public boolean initModel(String modelPath, String vaePath, int threads) {
        if (!nativeLibLoaded) return false;
        return nativeInitModel(modelPath, vaePath != null ? vaePath : "", threads);
    }

    public void unloadModel() {
        if (nativeLibLoaded) {
            nativeUnloadModel();
        }
    }

    public void cancel() {
        if (nativeLibLoaded) {
            nativeCancel();
        }
    }

    public boolean generateImage(
        String prompt,
        String negPrompt,
        String initImagePath,
        float strength,
        int width,
        int height,
        int steps,
        float cfgScale,
        int seed,
        String sampler,
        String outPngPath,
        ProgressCallback callback
    ) {
        if (!nativeLibLoaded) return false;
        return nativeGenerateImage(
            prompt,
            negPrompt != null ? negPrompt : "",
            initImagePath != null ? initImagePath : "",
            strength,
            width,
            height,
            steps,
            cfgScale,
            seed,
            sampler != null ? sampler : "euler",
            outPngPath,
            callback
        );
    }

    public boolean supportsNativeVideo() {
        if (!nativeLibLoaded) return false;
        return nativeSupportsVideo();
    }

    public String getLastError() {
        if (!nativeLibLoaded) return "libsd_jni not loaded";
        String err = nativeGetLastError();
        return err != null ? err : "";
    }
}
