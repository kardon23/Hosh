#include <jni.h>
#include <string>
#include <vector>
#include <mutex>
#include <atomic>
#include <cstring>
#include <algorithm>
#include <android/log.h>
#include <sys/auxv.h>
#include <asm/hwcap.h>

#include "llama.h"
#include "mtmd.h"
#include "mtmd-helper.h"

#define LOG_TAG "HooshLlamaJNI"
#define LOGI(...) __android_log_print(ANDROID_LOG_INFO, LOG_TAG, __VA_ARGS__)
#define LOGE(...) __android_log_print(ANDROID_LOG_ERROR, LOG_TAG, __VA_ARGS__)

namespace {
    std::mutex g_engine_mutex;
    llama_model* g_model = nullptr;
    llama_context* g_ctx = nullptr;
    mtmd_context* g_mtmd_ctx = nullptr;
    int g_applied_ctx = 0;
    std::atomic<bool> g_stop_requested(false);
    std::atomic<bool> g_backend_initialized(false);

    bool hoosh_abort_callback(void* /*data*/) {
        return g_stop_requested.load(std::memory_order_relaxed);
    }

    size_t valid_utf8_prefix_len(const std::string& s) {
        size_t i = 0;
        size_t n = s.size();
        while (i < n) {
            unsigned char c = static_cast<unsigned char>(s[i]);
            size_t seq_len = 0;
            if (c <= 0x7F) {
                seq_len = 1;
            } else if ((c & 0xE0) == 0xC0) {
                seq_len = 2;
            } else if ((c & 0xF0) == 0xE0) {
                seq_len = 3;
            } else if ((c & 0xF8) == 0xF0) {
                seq_len = 4;
            } else {
                i += 1;
                continue;
            }
            if (i + seq_len > n) {
                break;
            }
            bool valid_cont = true;
            for (size_t k = 1; k < seq_len; ++k) {
                if ((static_cast<unsigned char>(s[i + k]) & 0xC0) != 0x80) {
                    valid_cont = false;
                    break;
                }
            }
            if (!valid_cont) {
                i += 1;
                continue;
            }
            i += seq_len;
        }
        return i;
    }

    void emit_token_bytes(JNIEnv* env, jobject callback_obj, jmethodID mid, const std::string& text) {
        if (text.empty()) return;
        jsize len = static_cast<jsize>(text.size());
        jbyteArray arr = env->NewByteArray(len);
        if (!arr) return;
        env->SetByteArrayRegion(arr, 0, len, reinterpret_cast<const jbyte*>(text.data()));
        env->CallVoidMethod(callback_obj, mid, arr);
        env->DeleteLocalRef(arr);
        if (env->ExceptionCheck()) {
            env->ExceptionClear();
        }
    }

    void free_model_locked() {
        if (g_mtmd_ctx != nullptr) {
            mtmd_free(g_mtmd_ctx);
            g_mtmd_ctx = nullptr;
        }
        if (g_ctx != nullptr) {
            llama_free(g_ctx);
            g_ctx = nullptr;
        }
        if (g_model != nullptr) {
            llama_model_free(g_model);
            g_model = nullptr;
        }
        g_applied_ctx = 0;
    }

    std::string format_chat_fallback(
        const std::vector<std::string>& roles,
        const std::vector<std::string>& contents,
        const char* tmpl
    ) {
        bool looks_like_llama3 = tmpl && (std::strstr(tmpl, "<|start_header_id|>") != nullptr);
        std::string out;
        if (looks_like_llama3) {
            out += "<|begin_of_text|>";
            for (size_t i = 0; i < roles.size(); ++i) {
                out += "<|start_header_id|>" + roles[i] + "<|end_header_id|>\n\n" + contents[i] + "<|eot_id|>";
            }
            out += "<|start_header_id|>assistant<|end_header_id|>\n\n";
        } else {
            for (size_t i = 0; i < roles.size(); ++i) {
                out += "<|im_start|>" + roles[i] + "\n" + contents[i] + "<|im_end|>\n";
            }
            out += "<|im_start|>assistant\n";
        }
        return out;
    }

    std::string apply_model_chat_template(
        llama_model* model,
        const std::vector<std::string>& roles_vec,
        const std::vector<std::string>& contents_vec
    ) {
        const char* model_tmpl = llama_model_chat_template(model, nullptr);
        std::vector<llama_chat_message> chat_msgs(roles_vec.size());
        for (size_t i = 0; i < roles_vec.size(); ++i) {
            chat_msgs[i].role = roles_vec[i].c_str();
            chat_msgs[i].content = contents_vec[i].c_str();
        }

        std::string formatted_prompt;
        if (model_tmpl && !chat_msgs.empty()) {
            int32_t needed = llama_chat_apply_template(
                model_tmpl,
                chat_msgs.data(),
                chat_msgs.size(),
                true,
                nullptr,
                0
            );
            if (needed > 0) {
                std::vector<char> buf(static_cast<size_t>(needed) + 8, '\0');
                int32_t written = llama_chat_apply_template(
                    model_tmpl,
                    chat_msgs.data(),
                    chat_msgs.size(),
                    true,
                    buf.data(),
                    static_cast<int32_t>(buf.size())
                );
                if (written > 0) {
                    formatted_prompt.assign(buf.data(), static_cast<size_t>(written));
                }
            }
        }

        if (formatted_prompt.empty()) {
            formatted_prompt = format_chat_fallback(roles_vec, contents_vec, model_tmpl);
        }
        return formatted_prompt;
    }

    int sample_and_stream_tokens(
        JNIEnv* env,
        jobject callback_obj,
        jmethodID on_token_mid,
        int32_t start_pos,
        uint32_t ctx_cap,
        int32_t max_tokens,
        float temperature,
        float top_p,
        float repeat_penalty
    ) {
        const llama_vocab* vocab = llama_model_get_vocab(g_model);
        if (!vocab) return -3;

        auto sparams = llama_sampler_chain_default_params();
        llama_sampler* smpl = llama_sampler_chain_init(sparams);
        llama_sampler_chain_add(
            smpl,
            llama_sampler_init_penalties(llama_vocab_n_tokens(vocab), 64, repeat_penalty, 0.0f, 0.0f)
        );
        llama_sampler_chain_add(smpl, llama_sampler_init_top_k(40));
        llama_sampler_chain_add(smpl, llama_sampler_init_top_p(top_p, 1));
        llama_sampler_chain_add(smpl, llama_sampler_init_min_p(0.05f, 1));
        if (temperature <= 0.05f) {
            llama_sampler_chain_add(smpl, llama_sampler_init_greedy());
        } else {
            llama_sampler_chain_add(smpl, llama_sampler_init_temp(temperature));
            llama_sampler_chain_add(smpl, llama_sampler_init_dist(LLAMA_DEFAULT_SEED));
        }

        llama_batch_ext* batch = llama_batch_ext_init(g_ctx);
        if (!batch) {
            llama_sampler_free(smpl);
            return -5;
        }

        int32_t pos = start_pos;
        int generated = 0;
        int32_t safe_max = std::max(32, std::min(static_cast<int32_t>(max_tokens), 2048));
        std::string utf8_pending;

        while (generated < safe_max && static_cast<uint32_t>(pos) < ctx_cap) {
            if (g_stop_requested.load()) {
                break;
            }

            llama_token new_token_id = llama_sampler_sample(smpl, g_ctx, -1);
            if (llama_vocab_is_eog(vocab, new_token_id)) {
                break;
            }

            char piece_buf[256];
            int piece_len = llama_token_to_piece(vocab, new_token_id, piece_buf, sizeof(piece_buf), 0, true);
            if (piece_len > 0) {
                utf8_pending.append(piece_buf, static_cast<size_t>(piece_len));
                size_t valid_len = valid_utf8_prefix_len(utf8_pending);
                if (valid_len > 0) {
                    emit_token_bytes(env, callback_obj, on_token_mid, utf8_pending.substr(0, valid_len));
                    utf8_pending.erase(0, valid_len);
                }
            }

            generated++;

            llama_batch_ext_clear(batch);
            int32_t next_idx = llama_batch_ext_add_token(batch, 0, new_token_id);
            if (next_idx < 0) {
                break;
            }
            llama_pos next_pos = pos++;
            llama_batch_ext_set_pos(batch, next_idx, &next_pos);
            llama_batch_ext_set_output_logits(batch, next_idx, true);

            int rc = llama_process(g_ctx, LLAMA_PROCESS_TYPE_DECODE, batch);
            if (rc != 0) {
                break;
            }
        }

        if (!utf8_pending.empty()) {
            size_t valid_len = valid_utf8_prefix_len(utf8_pending);
            if (valid_len > 0) {
                emit_token_bytes(env, callback_obj, on_token_mid, utf8_pending.substr(0, valid_len));
            }
        }

        llama_batch_ext_free(batch);
        llama_sampler_free(smpl);
        return generated;
    }
}

extern "C" {

JNIEXPORT jstring JNICALL
Java_com_hooshoffline_app_LlamaEnginePlugin_nativeGetCpuFeatures(JNIEnv* env, jobject /*thiz*/) {
    std::vector<std::string> features;
#if defined(__aarch64__)
    unsigned long hwcaps = getauxval(AT_HWCAP);
    unsigned long hwcaps2 = getauxval(AT_HWCAP2);
    features.push_back("NEON");
    if (hwcaps & HWCAP_ASIMDDP) features.push_back("DOTPROD");
    if (hwcaps & HWCAP_FPHP) features.push_back("FP16");
    if (hwcaps & HWCAP_ASIMDHP) features.push_back("ASIMDHP");
#ifdef HWCAP2_I8MM
    if (hwcaps2 & HWCAP2_I8MM) features.push_back("I8MM");
#endif
#ifdef HWCAP2_SVE2
    if (hwcaps2 & HWCAP2_SVE2) features.push_back("SVE2");
#endif
#endif
    std::string joined;
    for (size_t i = 0; i < features.size(); ++i) {
        if (i > 0) joined += ",";
        joined += features[i];
    }
    return env->NewStringUTF(joined.c_str());
}

JNIEXPORT jboolean JNICALL
Java_com_hooshoffline_app_LlamaEnginePlugin_nativeLoadModel(
    JNIEnv* env,
    jobject /*thiz*/,
    jstring j_path,
    jint n_ctx,
    jint n_threads,
    jboolean /*use_gpu*/
) {
    if (!j_path) return JNI_FALSE;
    const char* c_path = env->GetStringUTFChars(j_path, nullptr);
    if (!c_path) return JNI_FALSE;
    std::string path(c_path);
    env->ReleaseStringUTFChars(j_path, c_path);

    std::lock_guard<std::mutex> lock(g_engine_mutex);

    if (!g_backend_initialized.exchange(true)) {
        llama_backend_init();
    }

    free_model_locked();
    g_stop_requested.store(false);

    llama_model_params mparams = llama_model_default_params();
    mparams.n_gpu_layers = 0;
    mparams.load_mode = LLAMA_LOAD_MODE_MMAP;

    g_model = llama_model_load_from_file(path.c_str(), mparams);
    if (!g_model) {
        LOGE("Failed to load GGUF model from %s", path.c_str());
        return JNI_FALSE;
    }

    int safe_ctx = std::max(512, std::min(static_cast<int>(n_ctx), 16384));
    int safe_threads = std::max(1, std::min(static_cast<int>(n_threads), 12));

    llama_context_params cparams = llama_context_default_params();
    cparams.n_ctx = static_cast<uint32_t>(safe_ctx);
    cparams.n_batch = static_cast<uint32_t>(std::min(512, safe_ctx));
    cparams.n_ubatch = static_cast<uint32_t>(std::min(256, safe_ctx));
    cparams.n_threads = safe_threads;
    cparams.n_threads_batch = safe_threads;

    g_ctx = llama_init_from_model(g_model, cparams);
    if (!g_ctx && safe_ctx > 1024) {
        int fallback_ctx = std::max(1024, safe_ctx / 2);
        cparams.n_ctx = static_cast<uint32_t>(fallback_ctx);
        cparams.n_batch = static_cast<uint32_t>(std::min(256, fallback_ctx));
        cparams.n_ubatch = static_cast<uint32_t>(std::min(128, fallback_ctx));
        g_ctx = llama_init_from_model(g_model, cparams);
        if (g_ctx) {
            safe_ctx = fallback_ctx;
        }
    }
    if (!g_ctx) {
        LOGE("Failed to create llama_context for model");
        free_model_locked();
        return JNI_FALSE;
    }

    g_applied_ctx = static_cast<int>(llama_n_ctx(g_ctx));
    llama_set_abort_callback(g_ctx, hoosh_abort_callback, nullptr);
    LOGI("Loaded model cleanly: ctx=%d, threads=%d", g_applied_ctx, safe_threads);
    return JNI_TRUE;
}

JNIEXPORT jboolean JNICALL
Java_com_hooshoffline_app_LlamaEnginePlugin_nativeLoadVisionModel(
    JNIEnv* env,
    jobject /*thiz*/,
    jstring j_model_path,
    jstring j_mmproj_path,
    jint n_ctx,
    jint n_threads
) {
    if (!j_model_path || !j_mmproj_path) return JNI_FALSE;
    const char* c_model = env->GetStringUTFChars(j_model_path, nullptr);
    const char* c_mmproj = env->GetStringUTFChars(j_mmproj_path, nullptr);
    if (!c_model || !c_mmproj) {
        if (c_model) env->ReleaseStringUTFChars(j_model_path, c_model);
        if (c_mmproj) env->ReleaseStringUTFChars(j_mmproj_path, c_mmproj);
        return JNI_FALSE;
    }
    std::string model_path(c_model);
    std::string mmproj_path(c_mmproj);
    env->ReleaseStringUTFChars(j_model_path, c_model);
    env->ReleaseStringUTFChars(j_mmproj_path, c_mmproj);

    std::lock_guard<std::mutex> lock(g_engine_mutex);

    if (!g_backend_initialized.exchange(true)) {
        llama_backend_init();
    }

    free_model_locked();
    g_stop_requested.store(false);

    llama_model_params mparams = llama_model_default_params();
    mparams.n_gpu_layers = 0;
    mparams.load_mode = LLAMA_LOAD_MODE_MMAP;

    g_model = llama_model_load_from_file(model_path.c_str(), mparams);
    if (!g_model) {
        LOGE("Failed to load Vision GGUF text model from %s", model_path.c_str());
        return JNI_FALSE;
    }

    int safe_ctx = std::max(2048, std::min(static_cast<int>(n_ctx), 16384));
    int safe_threads = std::max(1, std::min(static_cast<int>(n_threads), 12));

    llama_context_params cparams = llama_context_default_params();
    cparams.n_ctx = static_cast<uint32_t>(safe_ctx);
    cparams.n_batch = static_cast<uint32_t>(std::min(512, safe_ctx));
    cparams.n_ubatch = static_cast<uint32_t>(std::min(256, safe_ctx));
    cparams.n_threads = safe_threads;
    cparams.n_threads_batch = safe_threads;

    g_ctx = llama_init_from_model(g_model, cparams);
    if (!g_ctx) {
        LOGE("Failed to create llama_context for Vision model");
        free_model_locked();
        return JNI_FALSE;
    }

    mtmd_context_params vparams = mtmd_context_params_default();
    vparams.use_gpu = false;
    vparams.n_threads = safe_threads;
    vparams.media_marker = mtmd_default_marker();
    vparams.print_timings = false;
    vparams.warmup = false;

    g_mtmd_ctx = mtmd_init_from_file(mmproj_path.c_str(), g_model, vparams);
    if (!g_mtmd_ctx || !mtmd_support_vision(g_mtmd_ctx)) {
        LOGE("Failed to initialize mtmd vision projector from %s", mmproj_path.c_str());
        free_model_locked();
        return JNI_FALSE;
    }

    g_applied_ctx = static_cast<int>(llama_n_ctx(g_ctx));
    llama_set_abort_callback(g_ctx, hoosh_abort_callback, nullptr);
    LOGI("Loaded Vision+MMPROJ model cleanly: ctx=%d, threads=%d", g_applied_ctx, safe_threads);
    return JNI_TRUE;
}

JNIEXPORT jboolean JNICALL
Java_com_hooshoffline_app_LlamaEnginePlugin_nativeSupportsVision(JNIEnv* /*env*/, jobject /*thiz*/) {
    std::lock_guard<std::mutex> lock(g_engine_mutex);
    return (g_model != nullptr && g_ctx != nullptr && g_mtmd_ctx != nullptr && mtmd_support_vision(g_mtmd_ctx))
        ? JNI_TRUE
        : JNI_FALSE;
}

JNIEXPORT void JNICALL
Java_com_hooshoffline_app_LlamaEnginePlugin_nativeUnloadModel(JNIEnv* /*env*/, jobject /*thiz*/) {
    g_stop_requested.store(true);
    std::lock_guard<std::mutex> lock(g_engine_mutex);
    free_model_locked();
}

JNIEXPORT void JNICALL
Java_com_hooshoffline_app_LlamaEnginePlugin_nativeStopGeneration(JNIEnv* /*env*/, jobject /*thiz*/) {
    g_stop_requested.store(true);
}

JNIEXPORT jint JNICALL
Java_com_hooshoffline_app_LlamaEnginePlugin_nativeGetAppliedContextSize(JNIEnv* /*env*/, jobject /*thiz*/) {
    std::lock_guard<std::mutex> lock(g_engine_mutex);
    return g_applied_ctx;
}

JNIEXPORT jint JNICALL
Java_com_hooshoffline_app_LlamaEnginePlugin_nativeGetModelNLayer(JNIEnv* /*env*/, jobject /*thiz*/) {
    std::lock_guard<std::mutex> lock(g_engine_mutex);
    if (!g_model) return 0;
    return llama_model_n_layer(g_model);
}

JNIEXPORT jint JNICALL
Java_com_hooshoffline_app_LlamaEnginePlugin_nativeGetVocabSize(JNIEnv* /*env*/, jobject /*thiz*/) {
    std::lock_guard<std::mutex> lock(g_engine_mutex);
    if (!g_model) return 0;
    const llama_vocab* vocab = llama_model_get_vocab(g_model);
    return vocab ? llama_vocab_n_tokens(vocab) : 0;
}

JNIEXPORT jint JNICALL
Java_com_hooshoffline_app_LlamaEnginePlugin_nativeGenerateChat(
    JNIEnv* env,
    jobject /*thiz*/,
    jobjectArray j_roles,
    jobjectArray j_contents,
    jint max_tokens,
    jfloat temperature,
    jfloat top_p,
    jfloat repeat_penalty,
    jobject callback_obj
) {
    std::lock_guard<std::mutex> lock(g_engine_mutex);
    if (!g_model || !g_ctx || !callback_obj) {
        return -1;
    }

    g_stop_requested.store(false);

    jclass cb_cls = env->GetObjectClass(callback_obj);
    jmethodID on_token_mid = env->GetMethodID(cb_cls, "onTokenBytes", "([B)V");
    env->DeleteLocalRef(cb_cls);
    if (!on_token_mid) {
        return -2;
    }

    jsize msg_count = env->GetArrayLength(j_roles);
    std::vector<std::string> roles_vec;
    std::vector<std::string> contents_vec;
    roles_vec.reserve(msg_count);
    contents_vec.reserve(msg_count);

    for (jsize i = 0; i < msg_count; ++i) {
        jstring jr = static_cast<jstring>(env->GetObjectArrayElement(j_roles, i));
        jstring jc = static_cast<jstring>(env->GetObjectArrayElement(j_contents, i));
        const char* cr = jr ? env->GetStringUTFChars(jr, nullptr) : "user";
        const char* cc = jc ? env->GetStringUTFChars(jc, nullptr) : "";
        roles_vec.emplace_back(cr ? cr : "user");
        contents_vec.emplace_back(cc ? cc : "");
        if (jr) { env->ReleaseStringUTFChars(jr, cr); env->DeleteLocalRef(jr); }
        if (jc) { env->ReleaseStringUTFChars(jc, cc); env->DeleteLocalRef(jc); }
    }

    std::string formatted_prompt = apply_model_chat_template(g_model, roles_vec, contents_vec);
    const llama_vocab* vocab = llama_model_get_vocab(g_model);
    if (!vocab) return -3;

    llama_memory_clear(llama_get_memory(g_ctx), true);

    const bool add_bos = llama_vocab_get_add_bos(vocab);
    int n_prompt = -llama_tokenize(
        vocab,
        formatted_prompt.c_str(),
        static_cast<int32_t>(formatted_prompt.size()),
        nullptr,
        0,
        add_bos,
        true
    );
    if (n_prompt <= 0) {
        return -4;
    }

    uint32_t ctx_cap = llama_n_ctx(g_ctx);
    int32_t max_prompt_tokens = std::max<int32_t>(128, static_cast<int32_t>(ctx_cap) - 128);

    std::vector<llama_token> prompt_tokens(static_cast<size_t>(n_prompt));
    int actual_toks = llama_tokenize(
        vocab,
        formatted_prompt.c_str(),
        static_cast<int32_t>(formatted_prompt.size()),
        prompt_tokens.data(),
        static_cast<int32_t>(prompt_tokens.size()),
        add_bos,
        true
    );
    if (actual_toks < 0) {
        prompt_tokens.resize(static_cast<size_t>(-actual_toks));
        actual_toks = llama_tokenize(
            vocab,
            formatted_prompt.c_str(),
            static_cast<int32_t>(formatted_prompt.size()),
            prompt_tokens.data(),
            static_cast<int32_t>(prompt_tokens.size()),
            add_bos,
            true
        );
    }
    if (actual_toks <= 0) {
        return -4;
    }
    prompt_tokens.resize(static_cast<size_t>(actual_toks));

    if (actual_toks > max_prompt_tokens) {
        int32_t keep_head = std::min<int32_t>(256, max_prompt_tokens / 4);
        int32_t keep_tail = max_prompt_tokens - keep_head;
        std::vector<llama_token> trimmed;
        trimmed.reserve(static_cast<size_t>(max_prompt_tokens));
        trimmed.insert(trimmed.end(), prompt_tokens.begin(), prompt_tokens.begin() + keep_head);
        trimmed.insert(trimmed.end(), prompt_tokens.end() - keep_tail, prompt_tokens.end());
        prompt_tokens.swap(trimmed);
        actual_toks = static_cast<int32_t>(prompt_tokens.size());
    }

    int32_t batch_cap = static_cast<int32_t>(std::max<uint32_t>(1, llama_n_batch(g_ctx)));
    int32_t pos = 0;

    llama_batch_ext* batch = llama_batch_ext_init(g_ctx);
    if (!batch) {
        return -5;
    }

    for (int32_t offset = 0; offset < actual_toks; offset += batch_cap) {
        if (g_stop_requested.load()) {
            llama_batch_ext_free(batch);
            return 0;
        }
        int32_t chunk_len = std::min(batch_cap, actual_toks - offset);
        llama_batch_ext_clear(batch);
        for (int32_t j = 0; j < chunk_len; ++j) {
            int32_t idx = llama_batch_ext_add_token(batch, 0, prompt_tokens[offset + j]);
            if (idx < 0) {
                llama_batch_ext_free(batch);
                return -5;
            }
            llama_pos tok_pos = pos++;
            llama_batch_ext_set_pos(batch, idx, &tok_pos);
            if (offset + j == actual_toks - 1) {
                llama_batch_ext_set_output_logits(batch, idx, true);
            }
        }
        int rc = llama_process(g_ctx, LLAMA_PROCESS_TYPE_DECODE, batch);
        if (rc != 0) {
            LOGE("Prompt decode failed rc=%d", rc);
            llama_batch_ext_free(batch);
            return -5;
        }
    }

    llama_batch_ext_free(batch);
    return sample_and_stream_tokens(
        env, callback_obj, on_token_mid, pos, ctx_cap,
        max_tokens, temperature, top_p, repeat_penalty
    );
}

JNIEXPORT jint JNICALL
Java_com_hooshoffline_app_LlamaEnginePlugin_nativeGenerateVisionChat(
    JNIEnv* env,
    jobject /*thiz*/,
    jobjectArray j_roles,
    jobjectArray j_contents,
    jobjectArray j_image_paths,
    jint max_tokens,
    jfloat temperature,
    jfloat top_p,
    jfloat repeat_penalty,
    jobject callback_obj
) {
    std::lock_guard<std::mutex> lock(g_engine_mutex);
    if (!g_model || !g_ctx || !g_mtmd_ctx || !callback_obj) {
        return -1;
    }
    if (!mtmd_support_vision(g_mtmd_ctx)) {
        return -6;
    }

    g_stop_requested.store(false);

    jclass cb_cls = env->GetObjectClass(callback_obj);
    jmethodID on_token_mid = env->GetMethodID(cb_cls, "onTokenBytes", "([B)V");
    env->DeleteLocalRef(cb_cls);
    if (!on_token_mid) {
        return -2;
    }

    jsize msg_count = env->GetArrayLength(j_roles);
    std::vector<std::string> roles_vec;
    std::vector<std::string> contents_vec;
    roles_vec.reserve(msg_count);
    contents_vec.reserve(msg_count);

    for (jsize i = 0; i < msg_count; ++i) {
        jstring jr = static_cast<jstring>(env->GetObjectArrayElement(j_roles, i));
        jstring jc = static_cast<jstring>(env->GetObjectArrayElement(j_contents, i));
        const char* cr = jr ? env->GetStringUTFChars(jr, nullptr) : "user";
        const char* cc = jc ? env->GetStringUTFChars(jc, nullptr) : "";
        roles_vec.emplace_back(cr ? cr : "user");
        contents_vec.emplace_back(cc ? cc : "");
        if (jr) { env->ReleaseStringUTFChars(jr, cr); env->DeleteLocalRef(jr); }
        if (jc) { env->ReleaseStringUTFChars(jc, cc); env->DeleteLocalRef(jc); }
    }

    jsize img_count = j_image_paths ? env->GetArrayLength(j_image_paths) : 0;
    std::vector<std::string> image_paths;
    image_paths.reserve(img_count);
    for (jsize i = 0; i < img_count; ++i) {
        jstring jp = static_cast<jstring>(env->GetObjectArrayElement(j_image_paths, i));
        const char* cp = jp ? env->GetStringUTFChars(jp, nullptr) : "";
        if (cp && cp[0] != '\0') {
            image_paths.emplace_back(cp);
        }
        if (jp) { env->ReleaseStringUTFChars(jp, cp); env->DeleteLocalRef(jp); }
    }

    // Load bitmaps using mtmd image helper
    std::vector<mtmd_bitmap*> bitmaps;
    mtmd_helper_init_opt helper_opt = mtmd_helper_init_opt_default();
    for (const auto& img_path : image_paths) {
        mtmd_helper_bitmap_wrapper wrap = mtmd_helper_bitmap_init_from_file(g_mtmd_ctx, img_path.c_str(), false, helper_opt);
        if (!wrap.bitmap) {
            LOGE("Failed to decode attached image: %s", img_path.c_str());
            for (auto* b : bitmaps) mtmd_bitmap_free(b);
            return -7;
        }
        bitmaps.push_back(wrap.bitmap);
    }

    const char* marker = mtmd_default_marker();
    // Ensure the last user turn contains exactly bitmaps.size() markers
    if (!bitmaps.empty() && !contents_vec.empty()) {
        int last_user_idx = -1;
        for (int i = static_cast<int>(roles_vec.size()) - 1; i >= 0; --i) {
            if (roles_vec[i] == "user") {
                last_user_idx = i;
                break;
            }
        }
        if (last_user_idx >= 0) {
            std::string prefix;
            for (size_t k = 0; k < bitmaps.size(); ++k) {
                prefix += marker;
                prefix += "\n";
            }
            if (contents_vec[last_user_idx].find(marker) == std::string::npos) {
                contents_vec[last_user_idx] = prefix + contents_vec[last_user_idx];
            }
        }
    }

    std::string formatted_prompt = apply_model_chat_template(g_model, roles_vec, contents_vec);
    const llama_vocab* vocab = llama_model_get_vocab(g_model);
    if (!vocab) {
        for (auto* b : bitmaps) mtmd_bitmap_free(b);
        return -3;
    }

    llama_memory_clear(llama_get_memory(g_ctx), true);

    mtmd_input_text inp_text;
    inp_text.text = formatted_prompt.c_str();
    inp_text.text_len = formatted_prompt.size();
    inp_text.add_special = llama_vocab_get_add_bos(vocab);
    inp_text.parse_special = true;

    mtmd_input_chunks* chunks = mtmd_input_chunks_init();
    int32_t tok_rc = mtmd_tokenize(
        g_mtmd_ctx,
        chunks,
        &inp_text,
        bitmaps.empty() ? nullptr : bitmaps.data(),
        bitmaps.size()
    );

    for (auto* b : bitmaps) {
        mtmd_bitmap_free(b);
    }
    bitmaps.clear();

    if (tok_rc != 0) {
        LOGE("mtmd_tokenize failed rc=%d", tok_rc);
        mtmd_input_chunks_free(chunks);
        return -8;
    }

    llama_pos new_n_past = 0;
    int32_t batch_cap = static_cast<int32_t>(std::max<uint32_t>(1, llama_n_batch(g_ctx)));
    int32_t eval_rc = mtmd_helper_eval_chunks(
        g_mtmd_ctx,
        g_ctx,
        chunks,
        0,
        0,
        batch_cap,
        true,
        &new_n_past
    );
    mtmd_input_chunks_free(chunks);

    if (eval_rc != 0) {
        LOGE("mtmd_helper_eval_chunks failed rc=%d", eval_rc);
        return -9;
    }

    uint32_t ctx_cap = llama_n_ctx(g_ctx);
    return sample_and_stream_tokens(
        env, callback_obj, on_token_mid, static_cast<int32_t>(new_n_past), ctx_cap,
        max_tokens, temperature, top_p, repeat_penalty
    );
}

} // extern "C"
