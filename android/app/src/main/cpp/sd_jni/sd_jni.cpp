#include <jni.h>
#include <string>
#include <vector>
#include <mutex>
#include <atomic>
#include <cstring>
#include <algorithm>
#include <android/log.h>

#include "stable-diffusion.h"

#define STB_IMAGE_IMPLEMENTATION
#include "stb_image.h"
#define STB_IMAGE_WRITE_IMPLEMENTATION
#include "stb_image_write.h"

#define LOG_TAG "HooshSdJNI"
#define LOGI(...) __android_log_print(ANDROID_LOG_INFO, LOG_TAG, __VA_ARGS__)
#define LOGE(...) __android_log_print(ANDROID_LOG_ERROR, LOG_TAG, __VA_ARGS__)

namespace {
    std::mutex g_sd_mutex;
    sd_ctx_t* g_sd_ctx = nullptr;
    std::string g_loaded_model_path;
    std::atomic<bool> g_sd_cancel_requested(false);

    struct ProgressBridge {
        JNIEnv* env;
        jobject callback_obj;
        jmethodID on_progress_mid;
    };

    void sd_progress_trampoline(const sd_generation_progress_t* progress, void* data) {
        if (!progress || !data) return;
        ProgressBridge* bridge = static_cast<ProgressBridge*>(data);
        if (!bridge->env || !bridge->callback_obj || !bridge->on_progress_mid) return;
        const char* stage = progress->stage ? progress->stage : "sampling";
        jstring j_stage = bridge->env->NewStringUTF(stage);
        bridge->env->CallVoidMethod(
            bridge->callback_obj,
            bridge->on_progress_mid,
            j_stage,
            static_cast<jint>(progress->completed),
            static_cast<jint>(progress->total)
        );
        bridge->env->DeleteLocalRef(j_stage);
        if (bridge->env->ExceptionCheck()) {
            bridge->env->ExceptionClear();
        }
    }

    void free_sd_locked() {
        if (g_sd_ctx != nullptr) {
            sd_ctx_free(g_sd_ctx);
            g_sd_ctx = nullptr;
        }
        g_loaded_model_path.clear();
    }

    bool save_sd_image_tensor_png(const sd_tensor_t* tensor, const char* out_path) {
        if (!tensor || !out_path) return false;
        if (sd_tensor_type(tensor) != SD_TENSOR_U8 || sd_tensor_rank(tensor) < 3) {
            return false;
        }
        int c = static_cast<int>(sd_tensor_dim(tensor, 0));
        int w = static_cast<int>(sd_tensor_dim(tensor, 1));
        int h = static_cast<int>(sd_tensor_dim(tensor, 2));
        const void* data = sd_tensor_data(tensor);
        if (!data || c <= 0 || w <= 0 || h <= 0) return false;
        return stbi_write_png(out_path, w, h, c, data, w * c) != 0;
    }

    sd_tensor_t* load_rgb_image_tensor(const char* image_path) {
        if (!image_path || image_path[0] == '\0') return nullptr;
        int w = 0, h = 0, channels = 0;
        unsigned char* pixels = stbi_load(image_path, &w, &h, &channels, 3);
        if (!pixels || w <= 0 || h <= 0) {
            if (pixels) stbi_image_free(pixels);
            return nullptr;
        }
        int64_t shape[3] = { 3, w, h };
        size_t byte_size = static_cast<size_t>(w) * static_cast<size_t>(h) * 3;
        sd_tensor_t* tensor = sd_tensor_create(SD_TENSOR_U8, 3, shape, pixels, byte_size);
        stbi_image_free(pixels);
        return tensor;
    }
}

extern "C" {

JNIEXPORT jboolean JNICALL
Java_com_hooshoffline_app_SdEngineBridge_nativeInitModel(
    JNIEnv* env,
    jobject /*thiz*/,
    jstring j_model_path,
    jstring j_vae_path,
    jint n_threads
) {
    if (!j_model_path) return JNI_FALSE;
    const char* c_model = env->GetStringUTFChars(j_model_path, nullptr);
    const char* c_vae = j_vae_path ? env->GetStringUTFChars(j_vae_path, nullptr) : nullptr;
    if (!c_model) return JNI_FALSE;
    std::string model_path(c_model);
    std::string vae_path(c_vae ? c_vae : "");
    env->ReleaseStringUTFChars(j_model_path, c_model);
    if (j_vae_path && c_vae) env->ReleaseStringUTFChars(j_vae_path, c_vae);

    std::lock_guard<std::mutex> lock(g_sd_mutex);
    free_sd_locked();
    g_sd_cancel_requested.store(false);

    int safe_threads = std::max(1, std::min(static_cast<int>(n_threads), 10));

    sd_ctx_opt_t* ctx_opt = sd_ctx_opt_create();
    if (!ctx_opt) return JNI_FALSE;

    sd_opt_set_string(ctx_opt, "model_path", model_path.c_str());
    if (!vae_path.empty()) {
        sd_opt_set_string(ctx_opt, "vae_path", vae_path.c_str());
    }
    sd_opt_set_int(ctx_opt, "n_threads", safe_threads);
    sd_opt_set_bool(ctx_opt, "enable_mmap", true);
    sd_opt_set_bool(ctx_opt, "diffusion_flash_attn", true);

    sd_ctx_t* new_ctx = nullptr;
    sd_status_t st = sd_ctx_create(ctx_opt, &new_ctx);
    sd_opt_free(ctx_opt);

    if (st != SD_STATUS_OK || !new_ctx) {
        LOGE("sd_ctx_create failed: %s", sd_get_last_error());
        return JNI_FALSE;
    }

    g_sd_ctx = new_ctx;
    g_loaded_model_path = model_path;
    LOGI("Initialized stable-diffusion context cleanly (threads=%d)", safe_threads);
    return JNI_TRUE;
}

JNIEXPORT void JNICALL
Java_com_hooshoffline_app_SdEngineBridge_nativeUnloadModel(JNIEnv* /*env*/, jobject /*thiz*/) {
    g_sd_cancel_requested.store(true);
    std::lock_guard<std::mutex> lock(g_sd_mutex);
    free_sd_locked();
}

JNIEXPORT void JNICALL
Java_com_hooshoffline_app_SdEngineBridge_nativeCancel(JNIEnv* /*env*/, jobject /*thiz*/) {
    g_sd_cancel_requested.store(true);
    if (g_sd_ctx != nullptr) {
        sd_cancel_generation(g_sd_ctx, SD_CANCEL_ALL);
    }
}

JNIEXPORT jboolean JNICALL
Java_com_hooshoffline_app_SdEngineBridge_nativeGenerateImage(
    JNIEnv* env,
    jobject /*thiz*/,
    jstring j_prompt,
    jstring j_neg_prompt,
    jstring j_init_image_path,
    jfloat strength,
    jint width,
    jint height,
    jint steps,
    jfloat cfg_scale,
    jint seed,
    jstring j_sampler,
    jstring j_out_png_path,
    jobject progress_callback
) {
    std::lock_guard<std::mutex> lock(g_sd_mutex);
    if (!g_sd_ctx || !j_prompt || !j_out_png_path) return JNI_FALSE;

    const char* c_prompt = env->GetStringUTFChars(j_prompt, nullptr);
    const char* c_neg = j_neg_prompt ? env->GetStringUTFChars(j_neg_prompt, nullptr) : "";
    const char* c_init = j_init_image_path ? env->GetStringUTFChars(j_init_image_path, nullptr) : "";
    const char* c_sampler = j_sampler ? env->GetStringUTFChars(j_sampler, nullptr) : "euler";
    const char* c_out = env->GetStringUTFChars(j_out_png_path, nullptr);

    std::string prompt(c_prompt ? c_prompt : "");
    std::string neg_prompt(c_neg ? c_neg : "");
    std::string init_path(c_init ? c_init : "");
    std::string sampler(c_sampler && c_sampler[0] ? c_sampler : "euler");
    std::string out_path(c_out ? c_out : "");

    if (c_prompt) env->ReleaseStringUTFChars(j_prompt, c_prompt);
    if (j_neg_prompt && c_neg) env->ReleaseStringUTFChars(j_neg_prompt, c_neg);
    if (j_init_image_path && c_init) env->ReleaseStringUTFChars(j_init_image_path, c_init);
    if (j_sampler && c_sampler) env->ReleaseStringUTFChars(j_sampler, c_sampler);
    if (c_out) env->ReleaseStringUTFChars(j_out_png_path, c_out);

    g_sd_cancel_requested.store(false);
    sd_cancel_generation(g_sd_ctx, SD_CANCEL_RESET);

    ProgressBridge bridge{nullptr, nullptr, nullptr};
    if (progress_callback != nullptr) {
        jclass cls = env->GetObjectClass(progress_callback);
        jmethodID mid = env->GetMethodID(cls, "onProgress", "(Ljava/lang/String;II)V");
        env->DeleteLocalRef(cls);
        if (mid) {
            bridge = {env, progress_callback, mid};
            sd_progress_options_t popt{};
            popt.console_progress = false;
            popt.preview.mode = "none";
            popt.preview.interval = 0;
            sd_ctx_set_progress_callback(g_sd_ctx, sd_progress_trampoline, &bridge, &popt);
        }
    }

    sd_img_gen_opt_t* img_opt = sd_img_gen_opt_create();
    if (!img_opt) return JNI_FALSE;

    int safe_w = std::max(128, std::min(static_cast<int>(width), 1024));
    int safe_h = std::max(128, std::min(static_cast<int>(height), 1024));
    int safe_steps = std::max(1, std::min(static_cast<int>(steps), 60));

    sd_opt_set_string(img_opt, "prompt", prompt.c_str());
    if (!neg_prompt.empty()) {
        sd_opt_set_string(img_opt, "negative_prompt", neg_prompt.c_str());
    }
    sd_opt_set_int(img_opt, "width", safe_w);
    sd_opt_set_int(img_opt, "height", safe_h);
    sd_opt_set_int(img_opt, "sample.steps", safe_steps);
    sd_opt_set_float(img_opt, "sample.guidance.txt_cfg", cfg_scale);
    sd_opt_set_string(img_opt, "sample.method", sampler.c_str());
    sd_opt_set_int(img_opt, "seed", seed);
    sd_opt_set_bool(img_opt, "vae_tiling.enabled", true);

    sd_tensor_t* init_tensor = nullptr;
    if (!init_path.empty()) {
        init_tensor = load_rgb_image_tensor(init_path.c_str());
        if (init_tensor) {
            sd_opt_set_tensor(img_opt, "init_image", init_tensor);
            sd_opt_set_float(img_opt, "strength", std::max(0.05f, std::min(static_cast<float>(strength), 0.99f)));
        }
    }

    sd_result_t* result = nullptr;
    sd_status_t st = sd_generate_image(g_sd_ctx, img_opt, &result);

    if (init_tensor) sd_tensor_free(init_tensor);
    sd_opt_free(img_opt);
    sd_ctx_set_progress_callback(g_sd_ctx, nullptr, nullptr, nullptr);

    if (st != SD_STATUS_OK || !result || sd_result_get_image_count(result) == 0) {
        LOGE("sd_generate_image failed status=%d err=%s", static_cast<int>(st), sd_get_last_error());
        if (result) sd_result_free(result);
        return JNI_FALSE;
    }

    const sd_tensor_t* out_img = sd_result_get_image(result, 0);
    bool saved = save_sd_image_tensor_png(out_img, out_path.c_str());
    sd_result_free(result);
    return saved ? JNI_TRUE : JNI_FALSE;
}

JNIEXPORT jboolean JNICALL
Java_com_hooshoffline_app_SdEngineBridge_nativeSupportsVideo(JNIEnv* /*env*/, jobject /*thiz*/) {
    std::lock_guard<std::mutex> lock(g_sd_mutex);
    if (!g_sd_ctx) return JNI_FALSE;
    return sd_ctx_supports_video_generation(g_sd_ctx) ? JNI_TRUE : JNI_FALSE;
}

JNIEXPORT jstring JNICALL
Java_com_hooshoffline_app_SdEngineBridge_nativeGetLastError(JNIEnv* env, jobject /*thiz*/) {
    const char* err = sd_get_last_error();
    return env->NewStringUTF(err ? err : "");
}

} // extern "C"
