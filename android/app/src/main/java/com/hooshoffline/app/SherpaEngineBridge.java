package com.hooshoffline.app;

import android.content.Context;
import android.media.AudioFormat;
import android.media.AudioRecord;
import android.media.MediaCodec;
import android.media.MediaExtractor;
import android.media.MediaFormat;
import android.media.MediaRecorder;
import com.k2fsa.sherpa.onnx.FeatureConfig;
import com.k2fsa.sherpa.onnx.GeneratedAudio;
import com.k2fsa.sherpa.onnx.OfflineModelConfig;
import com.k2fsa.sherpa.onnx.OfflineRecognizer;
import com.k2fsa.sherpa.onnx.OfflineRecognizerConfig;
import com.k2fsa.sherpa.onnx.OfflineRecognizerResult;
import com.k2fsa.sherpa.onnx.OfflineStream;
import com.k2fsa.sherpa.onnx.OfflineTts;
import com.k2fsa.sherpa.onnx.OfflineTtsConfig;
import com.k2fsa.sherpa.onnx.OfflineTtsKokoroModelConfig;
import com.k2fsa.sherpa.onnx.OfflineTtsModelConfig;
import com.k2fsa.sherpa.onnx.OfflineTtsVitsModelConfig;
import com.k2fsa.sherpa.onnx.OfflineWhisperModelConfig;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.RandomAccessFile;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.atomic.AtomicBoolean;

public class SherpaEngineBridge {
    private static boolean nativeReady = false;

    static {
        try {
            try {
                System.loadLibrary("onnxruntime");
            } catch (Throwable ignored) {
            }
            System.loadLibrary("sherpa-onnx-jni");
            nativeReady = true;
        } catch (Throwable ignored) {
            nativeReady = false;
        }
    }

    public static boolean isNativeReady() {
        return nativeReady;
    }

    public static class SubtitleSegment {
        public final double startSec;
        public final double endSec;
        public final String text;

        public SubtitleSegment(double startSec, double endSec, String text) {
            this.startSec = startSec;
            this.endSec = endSec;
            this.text = text;
        }
    }

    public static class TranscribeOutput {
        public final String text;
        public final String language;
        public final double durationSec;
        public final List<SubtitleSegment> segments;

        public TranscribeOutput(String text, String language, double durationSec, List<SubtitleSegment> segments) {
            this.text = text;
            this.language = language;
            this.durationSec = durationSec;
            this.segments = segments;
        }
    }

    public static class TtsOutput {
        public final String filePath;
        public final int sampleRate;
        public final double durationSec;
        public final int numSpeakers;

        public TtsOutput(String filePath, int sampleRate, double durationSec, int numSpeakers) {
            this.filePath = filePath;
            this.sampleRate = sampleRate;
            this.durationSec = durationSec;
            this.numSpeakers = numSpeakers;
        }
    }

    private OfflineRecognizer recognizer = null;
    private String loadedWhisperKey = "";

    private OfflineTts tts = null;
    private String loadedTtsKey = "";

    private final AtomicBoolean isRecording = new AtomicBoolean(false);
    private Thread recordThread = null;
    private File pendingRawPcmFile = null;
    private File targetRecordWavFile = null;

    public synchronized void releaseRecognizer() {
        if (recognizer != null) {
            try {
                recognizer.release();
            } catch (Throwable ignored) {
            }
            recognizer = null;
            loadedWhisperKey = "";
        }
    }

    public synchronized void releaseTts() {
        if (tts != null) {
            try {
                tts.release();
            } catch (Throwable ignored) {
            }
            tts = null;
            loadedTtsKey = "";
        }
    }

    public synchronized void releaseAll() {
        stopRecordingInternal();
        releaseRecognizer();
        releaseTts();
    }

    public synchronized void initWhisper(
        String encoderPath,
        String decoderPath,
        String tokensPath,
        String language,
        int numThreads
    ) throws Exception {
        if (!nativeReady) {
            throw new IllegalStateException("کتابخانه بومی sherpa-onnx برای پردازش گفتار بارگذاری نشده است.");
        }
        File enc = new File(encoderPath);
        File dec = new File(decoderPath);
        File tok = new File(tokensPath);
        if (!enc.isFile() || !dec.isFile() || !tok.isFile()) {
            throw new IllegalArgumentException("فایل‌های encoder/decoder/tokens مدل Whisper کامل نیستند.");
        }

        String lang = (language == null || "auto".equalsIgnoreCase(language)) ? "" : language.trim().toLowerCase();
        int safeThreads = Math.max(1, Math.min(numThreads, 6));
        String key = encoderPath + "|" + decoderPath + "|" + tokensPath + "|" + lang + "|" + safeThreads;
        if (recognizer != null && key.equals(loadedWhisperKey)) {
            return;
        }

        releaseRecognizer();

        FeatureConfig featConfig = new FeatureConfig();
        featConfig.setSampleRate(16000);
        featConfig.setFeatureDim(80);

        OfflineWhisperModelConfig whisperCfg = new OfflineWhisperModelConfig();
        whisperCfg.setEncoder(enc.getAbsolutePath());
        whisperCfg.setDecoder(dec.getAbsolutePath());
        whisperCfg.setLanguage(lang);
        whisperCfg.setTask("transcribe");
        whisperCfg.setEnableTokenTimestamps(true);
        whisperCfg.setEnableSegmentTimestamps(true);

        OfflineModelConfig modelConfig = new OfflineModelConfig();
        modelConfig.setWhisper(whisperCfg);
        modelConfig.setTokens(tok.getAbsolutePath());
        modelConfig.setNumThreads(safeThreads);
        modelConfig.setProvider("cpu");
        modelConfig.setModelType("whisper");

        OfflineRecognizerConfig config = new OfflineRecognizerConfig();
        config.setFeatConfig(featConfig);
        config.setModelConfig(modelConfig);
        config.setDecodingMethod("greedy_search");

        recognizer = new OfflineRecognizer(null, config);
        loadedWhisperKey = key;
    }

    public TranscribeOutput transcribeFile(
        File audioFile,
        String encoderPath,
        String decoderPath,
        String tokensPath,
        String language,
        int threads
    ) throws Exception {
        initWhisper(encoderPath, decoderPath, tokensPath, language, threads);
        float[] samples = decodeAudioTo16kMonoFloat(audioFile);
        if (samples.length == 0) {
            throw new Exception("داده صوتی قابل پردازش در این فایل یافت نشد.");
        }

        double durationSec = samples.length / 16000.0;
        StringBuilder fullText = new StringBuilder();
        List<SubtitleSegment> segments = new ArrayList<>();
        String detectedLang = (language == null || language.isEmpty()) ? "auto" : language;

        final int chunkSamples = 28 * 16000; // Whisper 30s window minus safety margin
        synchronized (this) {
            if (recognizer == null) {
                throw new IllegalStateException("موتور Whisper آماده نیست.");
            }
            for (int offset = 0; offset < samples.length; offset += chunkSamples) {
                int len = Math.min(chunkSamples, samples.length - offset);
                if (len < 1600) break; // Ignore tiny <0.1s tail
                float[] slice = new float[len];
                System.arraycopy(samples, offset, slice, 0, len);

                double chunkOffsetSec = offset / 16000.0;
                double chunkDurSec = len / 16000.0;

                OfflineStream stream = recognizer.createStream();
                try {
                    stream.acceptWaveform(slice, 16000);
                    recognizer.decode(stream);
                    OfflineRecognizerResult result = recognizer.getResult(stream);
                    String chunkText = result != null && result.getText() != null ? result.getText().trim() : "";
                    if (result != null && result.getLang() != null && !result.getLang().trim().isEmpty()) {
                        detectedLang = result.getLang().trim();
                    }
                    if (!chunkText.isEmpty()) {
                        if (fullText.length() > 0) fullText.append(" ");
                        fullText.append(chunkText);

                        List<SubtitleSegment> tokenSegs = buildSegmentsFromTokens(
                            result.getTokens(),
                            result.getTimestamps(),
                            chunkOffsetSec,
                            chunkOffsetSec + chunkDurSec,
                            chunkText
                        );
                        segments.addAll(tokenSegs);
                    }
                } finally {
                    stream.release();
                }
            }
        }

        return new TranscribeOutput(fullText.toString().trim(), detectedLang, durationSec, segments);
    }

    private List<SubtitleSegment> buildSegmentsFromTokens(
        String[] tokens,
        float[] timestamps,
        double chunkStartSec,
        double chunkEndSec,
        String fallbackText
    ) {
        List<SubtitleSegment> out = new ArrayList<>();
        if (tokens == null || timestamps == null || tokens.length == 0 || tokens.length != timestamps.length) {
            out.add(new SubtitleSegment(chunkStartSec, chunkEndSec, fallbackText));
            return out;
        }

        StringBuilder cur = new StringBuilder();
        double segStart = chunkStartSec + Math.max(0f, timestamps[0]);
        double lastTs = segStart;

        for (int i = 0; i < tokens.length; i++) {
            String tok = tokens[i] != null ? tokens[i] : "";
            double ts = chunkStartSec + Math.max(0f, timestamps[i]);
            if (cur.length() == 0) {
                segStart = ts;
            }
            cur.append(tok);
            lastTs = ts;

            boolean longEnough = cur.length() >= 38 && (ts - segStart) >= 2.2;
            boolean endsSentence = tok.endsWith(".") || tok.endsWith("؟") || tok.endsWith("!") || tok.endsWith("،");
            boolean timeSplit = (ts - segStart) >= 5.5;
            if ((longEnough && endsSentence) || timeSplit) {
                String cleaned = cur.toString().trim();
                if (!cleaned.isEmpty()) {
                    out.add(new SubtitleSegment(segStart, Math.max(segStart + 0.4, lastTs), cleaned));
                }
                cur.setLength(0);
            }
        }
        String tail = cur.toString().trim();
        if (!tail.isEmpty()) {
            out.add(new SubtitleSegment(segStart, Math.max(segStart + 0.5, chunkEndSec), tail));
        }
        if (out.isEmpty() && !fallbackText.isEmpty()) {
            out.add(new SubtitleSegment(chunkStartSec, chunkEndSec, fallbackText));
        }
        return out;
    }

    public synchronized void initTts(
        String engineKind,
        String modelPath,
        String tokensPath,
        String dataDir,
        String voicesPath,
        String lexiconPath,
        int numThreads
    ) throws Exception {
        if (!nativeReady) {
            throw new IllegalStateException("کتابخانه بومی sherpa-onnx برای تبدیل متن به گفتار بارگذاری نشده است.");
        }
        File model = new File(modelPath);
        File tokens = new File(tokensPath);
        if (!model.isFile() || !tokens.isFile()) {
            throw new IllegalArgumentException("فایل‌های وزن یا توکن مدل TTS یافت نشدند.");
        }

        String kind = "kokoro".equalsIgnoreCase(engineKind) ? "kokoro" : "vits";
        int safeThreads = Math.max(1, Math.min(numThreads, 4));
        String key = kind + "|" + modelPath + "|" + tokensPath + "|" + dataDir + "|" + voicesPath + "|" + safeThreads;
        if (tts != null && key.equals(loadedTtsKey)) {
            return;
        }

        releaseTts();

        OfflineTtsModelConfig modelConfig = new OfflineTtsModelConfig();
        if ("kokoro".equals(kind)) {
            OfflineTtsKokoroModelConfig kokoro = new OfflineTtsKokoroModelConfig();
            kokoro.setModel(model.getAbsolutePath());
            kokoro.setVoices(voicesPath != null ? voicesPath : "");
            kokoro.setTokens(tokens.getAbsolutePath());
            kokoro.setDataDir(dataDir != null ? dataDir : "");
            kokoro.setLexicon(lexiconPath != null ? lexiconPath : "");
            kokoro.setLang("en");
            kokoro.setLengthScale(1.0f);
            modelConfig.setKokoro(kokoro);
        } else {
            OfflineTtsVitsModelConfig vits = new OfflineTtsVitsModelConfig();
            vits.setModel(model.getAbsolutePath());
            vits.setTokens(tokens.getAbsolutePath());
            vits.setDataDir(dataDir != null ? dataDir : "");
            vits.setLexicon(lexiconPath != null ? lexiconPath : "");
            vits.setNoiseScale(0.667f);
            vits.setNoiseScaleW(0.8f);
            vits.setLengthScale(1.0f);
            modelConfig.setVits(vits);
        }

        modelConfig.setNumThreads(safeThreads);
        modelConfig.setProvider("cpu");

        OfflineTtsConfig ttsConfig = new OfflineTtsConfig();
        ttsConfig.setModel(modelConfig);

        tts = new OfflineTts(null, ttsConfig);
        loadedTtsKey = key;
    }

    public synchronized TtsOutput synthesizeToWav(
        String text,
        int speakerId,
        float speed,
        File outWavFile
    ) throws Exception {
        if (tts == null) {
            throw new IllegalStateException("موتور TTS هنوز بارگذاری نشده است.");
        }
        String cleanText = text != null ? text.trim() : "";
        if (cleanText.isEmpty()) {
            throw new IllegalArgumentException("متن ورودی برای تولید صدا خالی است.");
        }
        File parent = outWavFile.getParentFile();
        if (parent != null && !parent.exists()) {
            parent.mkdirs();
        }
        float safeSpeed = Math.max(0.6f, Math.min(speed, 1.6f));
        int numSpeakers = Math.max(1, tts.numSpeakers());
        int safeSid = Math.max(0, Math.min(speakerId, numSpeakers - 1));

        GeneratedAudio audio = tts.generate(cleanText, safeSid, safeSpeed);
        if (audio == null || audio.getSamples() == null || audio.getSamples().length == 0) {
            throw new Exception("تولید فایل صوتی توسط موتور TTS ناموفق بود.");
        }
        boolean saved = audio.save(outWavFile.getAbsolutePath());
        if (!saved || !outWavFile.exists() || outWavFile.length() < 44) {
            throw new Exception("ذخیره فایل WAV در حافظه ناموفق بود.");
        }
        int sr = Math.max(8000, audio.getSampleRate());
        double durSec = audio.getSamples().length / (double) sr;
        return new TtsOutput(outWavFile.getAbsolutePath(), sr, durSec, numSpeakers);
    }

    public synchronized void startMicRecording(Context context, File targetWavFile) throws Exception {
        if (isRecording.get()) {
            throw new IllegalStateException("ضبط صدا هم‌اکنون فعال است.");
        }
        int sampleRate = 16000;
        int minBuf = AudioRecord.getMinBufferSize(
            sampleRate,
            AudioFormat.CHANNEL_IN_MONO,
            AudioFormat.ENCODING_PCM_16BIT
        );
        int bufSize = Math.max(minBuf * 2, 8192);
        AudioRecord recorder = new AudioRecord(
            MediaRecorder.AudioSource.MIC,
            sampleRate,
            AudioFormat.CHANNEL_IN_MONO,
            AudioFormat.ENCODING_PCM_16BIT,
            bufSize
        );
        if (recorder.getState() != AudioRecord.STATE_INITIALIZED) {
            recorder.release();
            throw new Exception("امکان راه‌اندازی میکروفون دستگاه وجود ندارد.");
        }

        File parent = targetWavFile.getParentFile();
        if (parent != null && !parent.exists()) parent.mkdirs();
        this.targetRecordWavFile = targetWavFile;
        this.pendingRawPcmFile = new File(targetWavFile.getAbsolutePath() + ".pcm");
        if (pendingRawPcmFile.exists()) pendingRawPcmFile.delete();

        isRecording.set(true);
        recorder.startRecording();
        final AudioRecord activeRec = recorder;
        final File rawOut = this.pendingRawPcmFile;

        recordThread = new Thread(() -> {
            byte[] buf = new byte[4096];
            try (FileOutputStream fos = new FileOutputStream(rawOut)) {
                while (isRecording.get()) {
                    int n = activeRec.read(buf, 0, buf.length);
                    if (n > 0) {
                        fos.write(buf, 0, n);
                    }
                }
                fos.flush();
            } catch (Exception ignored) {
            } finally {
                try {
                    activeRec.stop();
                } catch (Throwable ignored) {
                }
                try {
                    activeRec.release();
                } catch (Throwable ignored) {
                }
            }
        }, "HooshMicRecorder");
        recordThread.start();
    }

    public synchronized File stopMicRecording() throws Exception {
        return stopRecordingInternal();
    }

    private File stopRecordingInternal() {
        if (!isRecording.get() && recordThread == null) {
            return null;
        }
        isRecording.set(false);
        if (recordThread != null) {
            try {
                recordThread.join(2500);
            } catch (InterruptedException ignored) {
            }
            recordThread = null;
        }
        if (pendingRawPcmFile == null || targetRecordWavFile == null || !pendingRawPcmFile.exists()) {
            return null;
        }
        try {
            writePcm16MonoToWav(pendingRawPcmFile, targetRecordWavFile, 16000);
            pendingRawPcmFile.delete();
            return targetRecordWavFile;
        } catch (Exception e) {
            return null;
        }
    }

    private void writePcm16MonoToWav(File rawPcm, File wavOut, int sampleRate) throws Exception {
        long pcmBytes = rawPcm.length();
        try (FileInputStream fis = new FileInputStream(rawPcm);
             FileOutputStream fos = new FileOutputStream(wavOut)) {
            byte[] header = new byte[44];
            ByteBuffer bb = ByteBuffer.wrap(header).order(ByteOrder.LITTLE_ENDIAN);
            bb.put(new byte[]{'R', 'I', 'F', 'F'});
            bb.putInt((int) (36 + pcmBytes));
            bb.put(new byte[]{'W', 'A', 'V', 'E'});
            bb.put(new byte[]{'f', 'm', 't', ' '});
            bb.putInt(16); // PCM chunk size
            bb.putShort((short) 1); // PCM format
            bb.putShort((short) 1); // Mono
            bb.putInt(sampleRate);
            bb.putInt(sampleRate * 2); // ByteRate
            bb.putShort((short) 2); // BlockAlign
            bb.putShort((short) 16); // BitsPerSample
            bb.put(new byte[]{'d', 'a', 't', 'a'});
            bb.putInt((int) pcmBytes);
            fos.write(header);

            byte[] buf = new byte[16384];
            int r;
            while ((r = fis.read(buf)) != -1) {
                fos.write(buf, 0, r);
            }
            fos.flush();
        }
    }

    public float[] decodeAudioTo16kMonoFloat(File audioFile) throws Exception {
        if (audioFile == null || !audioFile.isFile()) {
            throw new IllegalArgumentException("فایل صوتی پیدا نشد.");
        }
        // Fast path for standard uncompressed 16-bit PCM WAV files
        if (audioFile.getName().toLowerCase().endsWith(".wav")) {
            try {
                float[] directWav = tryDecodePcmWav(audioFile);
                if (directWav != null && directWav.length > 0) {
                    return directWav;
                }
            } catch (Exception ignored) {
            }
        }

        MediaExtractor extractor = new MediaExtractor();
        MediaCodec codec = null;
        try {
            extractor.setDataSource(audioFile.getAbsolutePath());
            int audioTrackIdx = -1;
            MediaFormat format = null;
            for (int i = 0; i < extractor.getTrackCount(); i++) {
                MediaFormat f = extractor.getTrackFormat(i);
                String mime = f.getString(MediaFormat.KEY_MIME);
                if (mime != null && mime.startsWith("audio/")) {
                    audioTrackIdx = i;
                    format = f;
                    break;
                }
            }
            if (audioTrackIdx < 0 || format == null) {
                throw new Exception("هیچ ترک صوتی پشتیبانی‌شده‌ای در فایل یافت نشد.");
            }
            extractor.selectTrack(audioTrackIdx);
            String mime = format.getString(MediaFormat.KEY_MIME);
            int sampleRate = format.containsKey(MediaFormat.KEY_SAMPLE_RATE)
                ? format.getInteger(MediaFormat.KEY_SAMPLE_RATE)
                : 16000;
            int channels = format.containsKey(MediaFormat.KEY_CHANNEL_COUNT)
                ? format.getInteger(MediaFormat.KEY_CHANNEL_COUNT)
                : 1;

            codec = MediaCodec.createDecoderByType(mime);
            codec.configure(format, null, null, 0);
            codec.start();

            ByteArrayOutputStream pcmOut = new ByteArrayOutputStream();
            MediaCodec.BufferInfo info = new MediaCodec.BufferInfo();
            boolean sawInputEOS = false;
            boolean sawOutputEOS = false;
            final int maxDecodeBytes = 64 * 1024 * 1024; // Cap safety ~11 min stereo 48kHz

            while (!sawOutputEOS && pcmOut.size() < maxDecodeBytes) {
                if (!sawInputEOS) {
                    int inIdx = codec.dequeueInputBuffer(10000);
                    if (inIdx >= 0) {
                        ByteBuffer inBuf = codec.getInputBuffer(inIdx);
                        if (inBuf != null) {
                            int sampleSize = extractor.readSampleData(inBuf, 0);
                            if (sampleSize < 0) {
                                codec.queueInputBuffer(inIdx, 0, 0, 0L, MediaCodec.BUFFER_FLAG_END_OF_STREAM);
                                sawInputEOS = true;
                            } else {
                                codec.queueInputBuffer(inIdx, 0, sampleSize, extractor.getSampleTime(), 0);
                                extractor.advance();
                            }
                        }
                    }
                }

                int outIdx = codec.dequeueOutputBuffer(info, 10000);
                if (outIdx == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED) {
                    MediaFormat outFmt = codec.getOutputFormat();
                    if (outFmt.containsKey(MediaFormat.KEY_SAMPLE_RATE)) {
                        sampleRate = outFmt.getInteger(MediaFormat.KEY_SAMPLE_RATE);
                    }
                    if (outFmt.containsKey(MediaFormat.KEY_CHANNEL_COUNT)) {
                        channels = outFmt.getInteger(MediaFormat.KEY_CHANNEL_COUNT);
                    }
                } else if (outIdx >= 0) {
                    ByteBuffer outBuf = codec.getOutputBuffer(outIdx);
                    if (outBuf != null && info.size > 0) {
                        byte[] chunk = new byte[info.size];
                        outBuf.position(info.offset);
                        outBuf.get(chunk);
                        pcmOut.write(chunk);
                    }
                    codec.releaseOutputBuffer(outIdx, false);
                    if ((info.flags & MediaCodec.BUFFER_FLAG_END_OF_STREAM) != 0) {
                        sawOutputEOS = true;
                    }
                }
            }

            return pcm16To16kMonoFloat(pcmOut.toByteArray(), sampleRate, channels);
        } finally {
            if (codec != null) {
                try {
                    codec.stop();
                } catch (Throwable ignored) {
                }
                try {
                    codec.release();
                } catch (Throwable ignored) {
                }
            }
            extractor.release();
        }
    }

    private float[] tryDecodePcmWav(File wavFile) throws Exception {
        try (RandomAccessFile raf = new RandomAccessFile(wavFile, "r")) {
            byte[] riff = new byte[12];
            if (raf.read(riff) < 12) return null;
            if (riff[0] != 'R' || riff[1] != 'I' || riff[2] != 'F' || riff[3] != 'F'
                || riff[8] != 'W' || riff[9] != 'A' || riff[10] != 'V' || riff[11] != 'E') {
                return null;
            }
            int sampleRate = 16000;
            int channels = 1;
            int bitsPerSample = 16;
            int audioFormat = 1;
            byte[] dataBytes = null;

            byte[] hdr = new byte[8];
            while (raf.read(hdr) == 8) {
                String id = new String(hdr, 0, 4);
                int size = ByteBuffer.wrap(hdr, 4, 4).order(ByteOrder.LITTLE_ENDIAN).getInt();
                if (size < 0 || size > 64 * 1024 * 1024) break;
                if ("fmt ".equals(id)) {
                    byte[] fmt = new byte[size];
                    raf.readFully(fmt);
                    ByteBuffer bb = ByteBuffer.wrap(fmt).order(ByteOrder.LITTLE_ENDIAN);
                    audioFormat = bb.getShort() & 0xFFFF;
                    channels = bb.getShort() & 0xFFFF;
                    sampleRate = bb.getInt();
                    bb.getInt(); // byteRate
                    bb.getShort(); // blockAlign
                    bitsPerSample = bb.getShort() & 0xFFFF;
                } else if ("data".equals(id)) {
                    if (audioFormat != 1 || bitsPerSample != 16) {
                        return null; // Fallback to MediaExtractor for non-PCM/compressed WAV
                    }
                    dataBytes = new byte[size];
                    raf.readFully(dataBytes);
                    break;
                } else {
                    raf.skipBytes(size);
                }
                if ((size & 1) == 1 && raf.getFilePointer() < raf.length()) {
                    raf.skipBytes(1);
                }
            }
            if (dataBytes == null) return null;
            return pcm16To16kMonoFloat(dataBytes, sampleRate, channels);
        }
    }

    private float[] pcm16To16kMonoFloat(byte[] pcmBytes, int sampleRate, int channels) {
        if (pcmBytes == null || pcmBytes.length < 2) return new float[0];
        int ch = Math.max(1, channels);
        int sr = Math.max(8000, sampleRate);
        int totalFrames = (pcmBytes.length / 2) / ch;
        if (totalFrames <= 0) return new float[0];

        float[] mono = new float[totalFrames];
        ByteBuffer bb = ByteBuffer.wrap(pcmBytes).order(ByteOrder.LITTLE_ENDIAN);
        for (int i = 0; i < totalFrames; i++) {
            float sum = 0f;
            for (int c = 0; c < ch; c++) {
                short s = bb.getShort();
                sum += s / 32768.0f;
            }
            mono[i] = sum / ch;
        }

        if (sr == 16000) {
            return mono;
        }
        int outLen = Math.max(1, (int) Math.round(totalFrames * (16000.0 / sr)));
        float[] resampled = new float[outLen];
        double ratio = (double) (totalFrames - 1) / Math.max(1, outLen - 1);
        for (int i = 0; i < outLen; i++) {
            double srcIdx = i * ratio;
            int idx0 = (int) Math.floor(srcIdx);
            int idx1 = Math.min(totalFrames - 1, idx0 + 1);
            double frac = srcIdx - idx0;
            resampled[i] = (float) (mono[idx0] * (1.0 - frac) + mono[idx1] * frac);
        }
        return resampled;
    }
}
