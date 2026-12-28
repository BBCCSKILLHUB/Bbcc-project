package com.bbcc.skillhub;

import android.Manifest;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.webkit.WebResourceRequest;
import android.webkit.WebView;
import androidx.activity.EdgeToEdge;
import androidx.activity.OnBackPressedCallback;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebViewClient;

public class MainActivity extends BridgeActivity {

    private boolean isExternalAppOrDownloadUrl(String url) {
        if (url == null) return false;
        String lower = url.toLowerCase();
        return lower.startsWith("upi://")
                || lower.startsWith("tez://")
                || lower.startsWith("gpay://")
                || lower.startsWith("phonepe://")
                || lower.startsWith("paytmmp://")
                || lower.startsWith("bhim://")
                || lower.startsWith("credpay://")
                || lower.startsWith("intent://")
                || lower.startsWith("tel:")
                || lower.startsWith("mailto:")
                || lower.startsWith("whatsapp://")
                || lower.startsWith("https://wa.me/")
                || lower.startsWith("https://api.whatsapp.com/")
                || lower.contains(".apk");
    }

    private boolean launchExternalUrl(String url) {
        try {
            Intent intent;
            if (url.toLowerCase().startsWith("intent://")) {
                intent = Intent.parseUri(url, Intent.URI_INTENT_SCHEME);
            } else {
                intent = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
            }
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            startActivity(intent);
            return true;
        } catch (Exception ignored) {
            return true;
        }
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            if (ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS)
                    != PackageManager.PERMISSION_GRANTED) {
                ActivityCompat.requestPermissions(this,
                        new String[]{Manifest.permission.POST_NOTIFICATIONS}, 1001);
            }
        }

        WebView webView = getBridge() != null ? getBridge().getWebView() : null;
        if (webView != null) {
            String vName = "1.0.2";
            try {
                PackageInfo pInfo = getPackageManager().getPackageInfo(getPackageName(), 0);
                if (pInfo != null && pInfo.versionName != null) {
                    vName = pInfo.versionName.replaceFirst("^v", "");
                }
            } catch (Exception ignored) { }
            String ua = webView.getSettings().getUserAgentString();
            if (ua != null) {
                ua = ua.replace("; wv)", ")").replace(" wv)", ")").replaceAll("Version/\\d+\\.\\d+\\s+", "");
                if (!ua.contains("BBCCApp/")) {
                    ua = ua + " BBCCApp/v" + vName;
                }
                webView.getSettings().setUserAgentString(ua);
            }
            webView.setWebViewClient(new BridgeWebViewClient(getBridge()) {
                @Override
                public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                    String url = (request != null && request.getUrl() != null) ? request.getUrl().toString() : "";
                    if (isExternalAppOrDownloadUrl(url)) {
                        return launchExternalUrl(url);
                    }
                    return super.shouldOverrideUrlLoading(view, request);
                }
            });
        }

        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                WebView wv = getBridge() != null ? getBridge().getWebView() : null;
                if (wv == null) {
                    setEnabled(false);
                    getOnBackPressedDispatcher().onBackPressed();
                    setEnabled(true);
                    return;
                }
                wv.evaluateJavascript("(function(){return Boolean(window.__bbccCloseTopModal&&window.__bbccCloseTopModal())})()", res -> {
                    if ("true".equals(res)) return;
                    if (wv.canGoBack()) {
                        wv.goBack();
                        return;
                    }
                    setEnabled(false);
                    getOnBackPressedDispatcher().onBackPressed();
                    setEnabled(true);
                });
            }
        });
    }
}
