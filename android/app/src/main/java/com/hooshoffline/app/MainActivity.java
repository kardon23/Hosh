package com.hooshoffline.app;

import android.Manifest;
import android.content.ComponentCallbacks2;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.Settings;
import android.webkit.JavascriptInterface;
import android.webkit.WebSettings;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import com.getcapacitor.BridgeActivity;
import java.io.File;

public class MainActivity extends BridgeActivity {
    private static final int PERMISSION_REQUEST_CODE = 1001;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(LlamaEnginePlugin.class);
        registerPlugin(MultimodalEnginePlugin.class);
        super.onCreate(savedInstanceState);
        enableMediaPlaybackInWebView();
        registerAndroidBridge();
    }

    @Override
    public void onTrimMemory(int level) {
        super.onTrimMemory(level);
        if (level >= ComponentCallbacks2.TRIM_MEMORY_RUNNING_CRITICAL) {
            LlamaEnginePlugin.requestEmergencyStopOnLowMemory();
            if (this.bridge != null && this.bridge.getWebView() != null) {
                final String js = "window.dispatchEvent(new CustomEvent('hooshLowMemory',{detail:{level:"
                    + level + "}}));";
                this.bridge.getWebView().post(() -> this.bridge.getWebView().evaluateJavascript(js, null));
            }
        }
    }

    private void enableMediaPlaybackInWebView() {
        try {
            if (this.bridge != null && this.bridge.getWebView() != null) {
                WebSettings settings = this.bridge.getWebView().getSettings();
                settings.setMediaPlaybackRequiresUserGesture(false);
                settings.setAllowFileAccess(true);
                settings.setAllowContentAccess(true);
            }
        } catch (Exception ignored) {
        }
    }

    private void registerAndroidBridge() {
        try {
            if (this.bridge != null && this.bridge.getWebView() != null) {
                this.bridge.getWebView().addJavascriptInterface(
                    new AndroidPermissionsBridge(),
                    "HooshAndroidPermissions"
                );
            }
        } catch (Exception ignored) {
        }
    }

    private String resolveAndroidPermission(String key) {
        if ("notifications".equals(key) && Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            return Manifest.permission.POST_NOTIFICATIONS;
        }
        if ("microphone".equals(key)) {
            return Manifest.permission.RECORD_AUDIO;
        }
        return null;
    }

    private String resolveKeyForPermission(String perm) {
        if (Manifest.permission.RECORD_AUDIO.equals(perm)) {
            return "microphone";
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU && Manifest.permission.POST_NOTIFICATIONS.equals(perm)) {
            return "notifications";
        }
        return "";
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == PERMISSION_REQUEST_CODE && permissions != null && grantResults != null) {
            for (int i = 0; i < permissions.length; i++) {
                String key = resolveKeyForPermission(permissions[i]);
                boolean granted = i < grantResults.length && grantResults[i] == PackageManager.PERMISSION_GRANTED;
                if (!key.isEmpty() && this.bridge != null && this.bridge.getWebView() != null) {
                    final String js = "window.dispatchEvent(new CustomEvent('hooshPermissionResult',{detail:{key:'"
                        + key + "',granted:" + granted + "}}));";
                    this.bridge.getWebView().post(() -> this.bridge.getWebView().evaluateJavascript(js, null));
                }
            }
        }
    }

    public class AndroidPermissionsBridge {
        @JavascriptInterface
        public String getAppInternalPath() {
            File modelsRoot = new File(getFilesDir(), "HooshOffline");
            if (!modelsRoot.exists()) {
                modelsRoot.mkdirs();
            }
            return modelsRoot.getAbsolutePath();
        }

        @JavascriptInterface
        public String getPermissionStatus(String key) {
            String perm = resolveAndroidPermission(key);
            if (perm == null) {
                return "granted";
            }
            if (ContextCompat.checkSelfPermission(MainActivity.this, perm) == PackageManager.PERMISSION_GRANTED) {
                return "granted";
            }
            return "prompt";
        }

        @JavascriptInterface
        public void requestRuntimePermission(String key) {
            String perm = resolveAndroidPermission(key);
            if (perm == null) {
                return;
            }
            runOnUiThread(() -> {
                if (ContextCompat.checkSelfPermission(MainActivity.this, perm) != PackageManager.PERMISSION_GRANTED) {
                    ActivityCompat.requestPermissions(
                        MainActivity.this,
                        new String[]{perm},
                        PERMISSION_REQUEST_CODE
                    );
                }
            });
        }

        @JavascriptInterface
        public boolean isRationaleSuggested(String key) {
            String perm = resolveAndroidPermission(key);
            if (perm == null) {
                return false;
            }
            return ActivityCompat.shouldShowRequestPermissionRationale(MainActivity.this, perm);
        }

        @JavascriptInterface
        public void openAppSettings() {
            runOnUiThread(() -> {
                Intent intent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
                Uri uri = Uri.fromParts("package", getPackageName(), null);
                intent.setData(uri);
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                startActivity(intent);
            });
        }
    }
}
