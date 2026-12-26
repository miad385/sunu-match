package sn.sunumatch.camera;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.PowerManager;
import android.provider.Settings;
import android.view.WindowManager;
import android.webkit.CookieManager;
import android.webkit.GeolocationPermissions;
import android.webkit.PermissionRequest;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import java.util.ArrayList;
import java.util.List;

/**
 * Enveloppe Android dédiée aux téléphones caméras SUNU MATCH (ex. Tecno KL4 / Spark Go 1).
 * Ouvre la PWA officielle en plein écran, accorde caméra/micro/GPS automatiquement,
 * empêche la mise en veille et active le mode envoi Wi-Fi automatique.
 */
public class MainActivity extends Activity {
    private static final String BASE_URL = "https://sunu-match.netlify.app/matchs";
    private static final String ALLOWED_HOST = "sunu-match.netlify.app";
    private static final int REQ_PERMS = 2001;
    private static final int REQ_FILE = 2002;

    private WebView webView;
    private ValueCallback<Uri[]> pendingFileCallback;
    private long lastBackAt = 0L;

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        if (Build.VERSION.SDK_INT >= 21) {
            getWindow().setStatusBarColor(Color.parseColor("#0B1F16"));
            getWindow().setNavigationBarColor(Color.parseColor("#0B1F16"));
        }

        webView = new WebView(this);
        webView.setBackgroundColor(Color.parseColor("#0B1F16"));
        setContentView(webView);

        configureWebView();
        requestRequiredPermissions();
        requestBatteryExemption();
        startKeepAliveService();

        String initialUrl = extractUrlFromIntent(getIntent());
        webView.loadUrl(initialUrl != null ? initialUrl : BASE_URL);
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        String url = extractUrlFromIntent(intent);
        if (url != null && webView != null) {
            webView.loadUrl(url);
        }
    }

    @Override
    protected void onDestroy() {
        try {
            stopService(new Intent(this, CameraKeepAliveService.class));
        } catch (Throwable ignored) {
        }
        if (webView != null) {
            webView.destroy();
        }
        super.onDestroy();
    }

    @Override
    public void onBackPressed() {
        if (webView != null && webView.canGoBack()) {
            webView.goBack();
            return;
        }
        long now = System.currentTimeMillis();
        if (now - lastBackAt < 2000L) {
            super.onBackPressed();
        } else {
            lastBackAt = now;
            Toast.makeText(this, "Appuie encore pour quitter SUNU MATCH Caméra", Toast.LENGTH_SHORT).show();
        }
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == REQ_FILE && pendingFileCallback != null) {
            Uri[] result = null;
            if (resultCode == RESULT_OK && data != null) {
                if (data.getClipData() != null) {
                    int count = data.getClipData().getItemCount();
                    result = new Uri[count];
                    for (int i = 0; i < count; i++) {
                        result[i] = data.getClipData().getItemAt(i).getUri();
                    }
                } else if (data.getData() != null) {
                    result = new Uri[]{ data.getData() };
                }
            }
            pendingFileCallback.onReceiveValue(result);
            pendingFileCallback = null;
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    private void configureWebView() {
        WebSettings s = webView.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setAllowFileAccess(true);
        s.setAllowContentAccess(true);
        s.setGeolocationEnabled(true);
        s.setJavaScriptCanOpenWindowsAutomatically(true);
        s.setCacheMode(WebSettings.LOAD_DEFAULT);

        // Retire "; wv" pour la compatibilité auth et signale l'APK Caméra à la PWA (mode Wi-Fi auto).
        String ua = s.getUserAgentString();
        if (ua == null) ua = "";
        ua = ua.replace("; wv", "") + " SunuMatchCamera/1.0";
        s.setUserAgentString(ua);

        CookieManager cm = CookieManager.getInstance();
        cm.setAcceptCookie(true);
        if (Build.VERSION.SDK_INT >= 21) {
            cm.setAcceptThirdPartyCookies(webView, true);
        }

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public void onPageFinished(WebView view, String url) {
                super.onPageFinished(view, url);
                view.evaluateJavascript(
                    "window.SunuCameraApp = { version: '1.0.0', keepAlive: true };",
                    null
                );
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                if (uri == null) return false;
                String scheme = uri.getScheme();
                if (!"http".equals(scheme) && !"https".equals(scheme)) {
                    try {
                        startActivity(new Intent(Intent.ACTION_VIEW, uri));
                    } catch (Throwable ignored) {
                    }
                    return true;
                }
                return false;
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest req, WebResourceError err) {
                if (req != null && req.isForMainFrame()) {
                    String html = "<html><body style='background:#0b1f16;color:#f8fafc;font-family:sans-serif;padding:28px;text-align:center;'>"
                        + "<h2>SUNU MATCH Caméra</h2>"
                        + "<p>Connexion réseau indisponible pour charger l'application.</p>"
                        + "<button onclick=\"location.href='" + BASE_URL + "'\" style='background:#16a34a;color:#fff;border:none;border-radius:12px;padding:14px 24px;font-size:16px;font-weight:bold;'>Réessayer</button>"
                        + "</body></html>";
                    view.loadDataWithBaseURL(BASE_URL, html, "text/html", "utf-8", null);
                }
            }
        });

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onPermissionRequest(final PermissionRequest request) {
                runOnUiThread(() -> {
                    Uri origin = request.getOrigin();
                    if (origin != null && ALLOWED_HOST.equalsIgnoreCase(origin.getHost())) {
                        request.grant(request.getResources());
                    } else {
                        request.deny();
                    }
                });
            }

            @Override
            public void onGeolocationPermissionsShowPrompt(String origin, GeolocationPermissions.Callback callback) {
                boolean allow = origin != null && origin.contains(ALLOWED_HOST);
                callback.invoke(origin, allow, false);
            }

            @Override
            public boolean onShowFileChooser(
                WebView vw,
                ValueCallback<Uri[]> filePathCallback,
                FileChooserParams fileChooserParams
            ) {
                if (pendingFileCallback != null) {
                    pendingFileCallback.onReceiveValue(null);
                }
                pendingFileCallback = filePathCallback;
                Intent intent = new Intent(Intent.ACTION_GET_CONTENT);
                intent.addCategory(Intent.CATEGORY_OPENABLE);
                intent.setType("video/*");
                intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, false);
                try {
                    startActivityForResult(Intent.createChooser(intent, "Choisir une vidéo"), REQ_FILE);
                    return true;
                } catch (Throwable e) {
                    pendingFileCallback = null;
                    return false;
                }
            }
        });
    }

    private String extractUrlFromIntent(Intent intent) {
        if (intent == null) return null;
        Uri data = intent.getData();
        if (data != null && ALLOWED_HOST.equalsIgnoreCase(data.getHost())) {
            return data.toString();
        }
        return null;
    }

    private void requestRequiredPermissions() {
        if (Build.VERSION.SDK_INT < 23) return;
        List<String> needed = new ArrayList<>();
        String[] perms = Build.VERSION.SDK_INT >= 33
            ? new String[]{
                Manifest.permission.CAMERA,
                Manifest.permission.RECORD_AUDIO,
                Manifest.permission.ACCESS_FINE_LOCATION,
                Manifest.permission.POST_NOTIFICATIONS
            }
            : new String[]{
                Manifest.permission.CAMERA,
                Manifest.permission.RECORD_AUDIO,
                Manifest.permission.ACCESS_FINE_LOCATION
            };
        for (String p : perms) {
            if (checkSelfPermission(p) != PackageManager.PERMISSION_GRANTED) {
                needed.add(p);
            }
        }
        if (!needed.isEmpty()) {
            requestPermissions(needed.toArray(new String[0]), REQ_PERMS);
        }
    }

    @SuppressLint("BatteryLife")
    private void requestBatteryExemption() {
        if (Build.VERSION.SDK_INT < 23) return;
        try {
            PowerManager pm = (PowerManager) getSystemService(POWER_SERVICE);
            if (pm != null && !pm.isIgnoringBatteryOptimizations(getPackageName())) {
                Intent i = new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS);
                i.setData(Uri.parse("package:" + getPackageName()));
                startActivity(i);
            }
        } catch (Throwable ignored) {
        }
    }

    private void startKeepAliveService() {
        try {
            Intent svc = new Intent(this, CameraKeepAliveService.class);
            if (Build.VERSION.SDK_INT >= 26) {
                startForegroundService(svc);
            } else {
                startService(svc);
            }
        } catch (Throwable ignored) {
        }
    }
}
