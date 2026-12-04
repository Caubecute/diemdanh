package vn.msnghi.diemdanh;

import android.Manifest;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.print.PrintAttributes;
import android.print.PrintDocumentAdapter;
import android.print.PrintManager;
import android.provider.MediaStore;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;
import android.widget.Toast;

import androidx.core.content.FileProvider;

import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;

/**
 * App Điểm Danh: mở trang điểm danh trên Cloudflare trong WebView.
 * - BẮT BUỘC có Internet: không có mạng thì hiện màn hình "Cần kết nối Internet", không mở trang, không dùng bộ nhớ đệm.
 * - Cầu nối window.AndroidApp cho trang web: in / lưu PDF, chia sẻ (Zalo), sao chép, lưu file Excel, nói để nhập nhận xét.
 */
public class MainActivity extends Activity {
    static final String HOME = "https://diemdanh.ledangkhoa199.workers.dev/";
    static final String HOST = "diemdanh.ledangkhoa199.workers.dev";
    static final int REQ_MIC = 7;

    private WebView web;
    private LinearLayout offline;
    private TextView offlineMsg;
    private ProgressBar progress;
    private ConnectivityManager cm;
    private ConnectivityManager.NetworkCallback netCb;
    private final Handler ui = new Handler(Looper.getMainLooper());
    private boolean loadedOnce = false;
    private boolean pageError = false;

    // giọng nói
    private SpeechRecognizer recognizer;
    private boolean listening = false;
    private String speechLang = "en-US";
    private int emptyRounds = 0;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        cm = (ConnectivityManager) getSystemService(Context.CONNECTIVITY_SERVICE);

        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.parseColor("#F3F6F5"));

        web = new WebView(this);
        root.addView(web, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));

        progress = new ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal);
        progress.setIndeterminate(false);
        progress.setMax(100);
        progress.getProgressDrawable().setTint(Color.parseColor("#5EEAD4"));
        FrameLayout.LayoutParams pl = new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(3));
        pl.gravity = Gravity.TOP;
        root.addView(progress, pl);

        offline = buildOfflineView();
        root.addView(offline, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        setContentView(root);

        setupWebView();
        watchNetwork();
        openIfOnline();
    }

    private int dp(int v) {
        return (int) TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v, getResources().getDisplayMetrics());
    }

    // ---------------- màn hình mất mạng ----------------
    private LinearLayout buildOfflineView() {
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setGravity(Gravity.CENTER);
        box.setPadding(dp(32), dp(32), dp(32), dp(32));
        box.setBackgroundColor(Color.parseColor("#F3F6F5"));
        box.setClickable(true);

        TextView icon = new TextView(this);
        icon.setText("📡");
        icon.setTextSize(56);
        icon.setGravity(Gravity.CENTER);
        box.addView(icon);

        TextView title = new TextView(this);
        title.setText("Cần kết nối Internet");
        title.setTextSize(22);
        title.setTypeface(Typeface.DEFAULT_BOLD);
        title.setTextColor(Color.parseColor("#10201B"));
        title.setGravity(Gravity.CENTER);
        title.setPadding(0, dp(12), 0, dp(8));
        box.addView(title);

        offlineMsg = new TextView(this);
        offlineMsg.setText("App Điểm Danh chỉ dùng được khi có mạng.\nHãy bật Wi-Fi hoặc dữ liệu di động rồi bấm Thử lại.");
        offlineMsg.setTextSize(15);
        offlineMsg.setTextColor(Color.parseColor("#5D6D67"));
        offlineMsg.setGravity(Gravity.CENTER);
        offlineMsg.setLineSpacing(0, 1.2f);
        box.addView(offlineMsg);

        Button retry = new Button(this);
        retry.setText("Thử lại");
        retry.setAllCaps(false);
        retry.setTextSize(16);
        retry.setTypeface(Typeface.DEFAULT_BOLD);
        retry.setTextColor(Color.WHITE);
        GradientDrawable bg = new GradientDrawable();
        bg.setColor(Color.parseColor("#0F766E"));
        bg.setCornerRadius(dp(14));
        retry.setBackground(bg);
        retry.setPadding(dp(36), dp(12), dp(36), dp(12));
        LinearLayout.LayoutParams bl = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        bl.topMargin = dp(24);
        retry.setOnClickListener(v -> openIfOnline());
        box.addView(retry, bl);

        Button wifi = new Button(this);
        wifi.setText("Mở cài đặt mạng");
        wifi.setAllCaps(false);
        wifi.setTextColor(Color.parseColor("#0F766E"));
        wifi.setBackgroundColor(Color.TRANSPARENT);
        wifi.setOnClickListener(v -> {
            try { startActivity(new Intent(android.provider.Settings.ACTION_WIRELESS_SETTINGS)); } catch (Exception ignored) { }
        });
        LinearLayout.LayoutParams wl = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        wl.topMargin = dp(6);
        box.addView(wifi, wl);
        box.setVisibility(View.GONE);
        return box;
    }

    private boolean isOnline() {
        if (cm == null) return false;
        Network n = cm.getActiveNetwork();
        if (n == null) return false;
        NetworkCapabilities c = cm.getNetworkCapabilities(n);
        return c != null && c.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET);
    }

    private void showOffline(String msg) {
        if (listening) stopListening(true);
        if (msg != null) offlineMsg.setText(msg);
        offline.setVisibility(View.VISIBLE);
        web.setVisibility(View.INVISIBLE);
        progress.setVisibility(View.GONE);
    }

    private void showWeb() {
        offline.setVisibility(View.GONE);
        web.setVisibility(View.VISIBLE);
    }

    private void openIfOnline() {
        if (!isOnline()) {
            showOffline("App Điểm Danh chỉ dùng được khi có mạng.\nHãy bật Wi-Fi hoặc dữ liệu di động rồi bấm Thử lại.");
            return;
        }
        pageError = false;
        showWeb();
        if (!loadedOnce) { loadedOnce = true; web.loadUrl(HOME); }
        else web.reload();
    }

    private void watchNetwork() {
        if (cm == null) return;
        netCb = new ConnectivityManager.NetworkCallback() {
            @Override public void onAvailable(Network network) {
                ui.postDelayed(() -> {
                    if (offline.getVisibility() == View.VISIBLE) openIfOnline();
                    else web.evaluateJavascript("window.appOnline&&window.appOnline()", null);
                }, 600);
            }
            @Override public void onLost(Network network) {
                ui.postDelayed(() -> {
                    if (!isOnline()) showOffline("Mất kết nối Internet.\nCác thay đổi chưa lưu vẫn được giữ trên máy và sẽ tự gửi khi có mạng lại.");
                }, 1500);
            }
        };
        try { cm.registerDefaultNetworkCallback(netCb); } catch (Exception ignored) { }
    }

    // ---------------- WebView ----------------
    private void setupWebView() {
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setCacheMode(WebSettings.LOAD_NO_CACHE);      // luôn lấy bản mới nhất từ máy chủ, không chạy bản cũ khi mất mạng
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setTextZoom(100);
        s.setUserAgentString(s.getUserAgentString() + " DiemDanhApp/" + BuildConfigVersion());
        web.setOverScrollMode(View.OVER_SCROLL_NEVER);
        web.addJavascriptInterface(new Bridge(), "AndroidApp");

        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest req) {
                Uri u = req.getUrl();
                if (HOST.equals(u.getHost()) && !"/app".equals(u.getPath()) && !"/app.apk".equals(u.getPath())) return false;
                try { startActivity(new Intent(Intent.ACTION_VIEW, u)); } catch (ActivityNotFoundException e) { toast("Không mở được liên kết này."); }
                return true;
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest req, WebResourceError err) {
                if (req.isForMainFrame()) {
                    pageError = true;
                    showOffline(isOnline() ? "Không mở được trang điểm danh.\nMạng yếu hoặc máy chủ đang bận – bấm Thử lại." :
                            "App Điểm Danh chỉ dùng được khi có mạng.\nHãy bật Wi-Fi hoặc dữ liệu di động rồi bấm Thử lại.");
                }
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                progress.setVisibility(View.GONE);
                if (!pageError) showWeb();
            }
        });

        web.setWebChromeClient(new WebChromeClient() {
            @Override public void onProgressChanged(WebView view, int p) {
                progress.setVisibility(p < 100 ? View.VISIBLE : View.GONE);
                progress.setProgress(p);
            }
            @Override public void onPermissionRequest(PermissionRequest request) {
                ui.post(() -> request.deny());
            }
        });
    }

    private String BuildConfigVersion() {
        try { return getPackageManager().getPackageInfo(getPackageName(), 0).versionName; } catch (Exception e) { return "1"; }
    }

    private void toast(String m) { ui.post(() -> Toast.makeText(this, m, Toast.LENGTH_SHORT).show()); }

    private void js(String fn, String type, String text) {
        String code = "window." + fn + "&&window." + fn + "(" + JSONObject.quote(type) + "," + JSONObject.quote(text == null ? "" : text) + ")";
        ui.post(() -> web.evaluateJavascript(code, null));
    }

    @SuppressWarnings("deprecation")
    @Override
    public void onBackPressed() {
        if (offline.getVisibility() == View.VISIBLE) { finish(); return; }
        web.evaluateJavascript("(window.appBack&&window.appBack())?'1':'0'", v -> {
            if (v == null || !v.contains("1")) {
                if (web.canGoBack()) web.goBack(); else finish();
            }
        });
    }

    @Override protected void onResume() {
        super.onResume();
        web.onResume();
        if (offline.getVisibility() == View.VISIBLE && isOnline()) openIfOnline();
        else if (!isOnline()) showOffline(null);
    }

    @Override protected void onPause() {
        super.onPause();
        if (listening) stopListening(true);
        web.onPause();
    }

    @Override protected void onDestroy() {
        try { if (cm != null && netCb != null) cm.unregisterNetworkCallback(netCb); } catch (Exception ignored) { }
        if (recognizer != null) { recognizer.destroy(); recognizer = null; }
        web.destroy();
        super.onDestroy();
    }

    // ---------------- giọng nói (SpeechRecognizer của Android) ----------------
    private void startListening(String lang) {
        speechLang = lang == null || lang.isEmpty() ? "en-US" : lang;
        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO}, REQ_MIC);
            return;
        }
        if (!SpeechRecognizer.isRecognitionAvailable(this)) {
            js("__appSpeech", "error", "Máy chưa có dịch vụ nhận giọng nói (cài ứng dụng Google để dùng).");
            return;
        }
        if (recognizer == null) {
            recognizer = SpeechRecognizer.createSpeechRecognizer(this);
            recognizer.setRecognitionListener(new Listener());
        }
        listening = true;
        emptyRounds = 0;
        listenOnce();
    }

    private void listenOnce() {
        Intent i = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
        i.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
        i.putExtra(RecognizerIntent.EXTRA_LANGUAGE, speechLang);
        i.putExtra(RecognizerIntent.EXTRA_LANGUAGE_PREFERENCE, speechLang);
        i.putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true);
        i.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1);
        i.putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS, 2500L);
        try { recognizer.startListening(i); }
        catch (Exception e) { listening = false; js("__appSpeech", "error", "Không bật được micro."); js("__appSpeech", "end", ""); }
    }

    private void stopListening(boolean notify) {
        listening = false;
        if (recognizer != null) { try { recognizer.cancel(); } catch (Exception ignored) { } }
        if (notify) js("__appSpeech", "end", "");
    }

    private class Listener implements RecognitionListener {
        @Override public void onReadyForSpeech(Bundle params) { }
        @Override public void onBeginningOfSpeech() { }
        @Override public void onRmsChanged(float rmsdB) { }
        @Override public void onBufferReceived(byte[] buffer) { }
        @Override public void onEndOfSpeech() { }
        @Override public void onEvent(int eventType, Bundle params) { }

        @Override public void onPartialResults(Bundle b) {
            String t = first(b);
            if (listening && t != null && !t.isEmpty()) js("__appSpeech", "partial", t);
        }

        @Override public void onResults(Bundle b) {
            String t = first(b);
            if (!listening) return;
            if (t != null && !t.isEmpty()) { emptyRounds = 0; js("__appSpeech", "final", t); }
            ui.postDelayed(() -> { if (listening) listenOnce(); }, 150);   // nghe tiếp cho tới khi bấm dừng
        }

        @Override public void onError(int error) {
            if (!listening) return;
            if ((error == SpeechRecognizer.ERROR_NO_MATCH || error == SpeechRecognizer.ERROR_SPEECH_TIMEOUT) && ++emptyRounds < 3) {
                ui.postDelayed(() -> { if (listening) listenOnce(); }, 150);
                return;
            }
            listening = false;
            String msg;
            switch (error) {
                case SpeechRecognizer.ERROR_NO_MATCH:
                case SpeechRecognizer.ERROR_SPEECH_TIMEOUT: msg = ""; break;
                case SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS: msg = "Chưa cho phép dùng micro."; break;
                case SpeechRecognizer.ERROR_NETWORK:
                case SpeechRecognizer.ERROR_NETWORK_TIMEOUT: msg = "Mạng yếu, chưa nhận được giọng nói."; break;
                default: msg = "Không nghe rõ, thử lại nhé.";
            }
            if (!msg.isEmpty()) js("__appSpeech", "error", msg);
            js("__appSpeech", "end", "");
        }

        private String first(Bundle b) {
            if (b == null) return null;
            ArrayList<String> r = b.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
            return r == null || r.isEmpty() ? null : r.get(0);
        }
    }

    @Override
    public void onRequestPermissionsResult(int code, String[] perms, int[] res) {
        super.onRequestPermissionsResult(code, perms, res);
        if (code != REQ_MIC) return;
        if (res.length > 0 && res[0] == PackageManager.PERMISSION_GRANTED) startListening(speechLang);
        else { js("__appSpeech", "error", "Cần cho phép micro để nói nhận xét."); js("__appSpeech", "end", ""); }
    }

    // ---------------- cầu nối cho trang web ----------------
    private class Bridge {
        @JavascriptInterface public boolean isApp() { return true; }

        @JavascriptInterface public void copy(String text) {
            ui.post(() -> {
                ClipboardManager c = (ClipboardManager) getSystemService(Context.CLIPBOARD_SERVICE);
                if (c != null) c.setPrimaryClip(ClipData.newPlainText("Điểm Danh", text));
                if (Build.VERSION.SDK_INT < 33) toast("Đã sao chép");
            });
        }

        @JavascriptInterface public void share(String text, String title) {
            ui.post(() -> {
                Intent i = new Intent(Intent.ACTION_SEND);
                i.setType("text/plain");
                i.putExtra(Intent.EXTRA_TEXT, text);
                if (title != null) i.putExtra(Intent.EXTRA_SUBJECT, title);
                try { startActivity(Intent.createChooser(i, "Gửi báo cáo qua…")); } catch (Exception e) { toast("Không mở được bảng chia sẻ."); }
            });
        }

        @JavascriptInterface public void print(String title) {
            ui.post(() -> {
                PrintManager pm = (PrintManager) getSystemService(Context.PRINT_SERVICE);
                if (pm == null) { toast("Máy chưa hỗ trợ in."); return; }
                String name = title == null || title.isEmpty() ? "BaoCao" : title;
                PrintDocumentAdapter ad = web.createPrintDocumentAdapter(name);
                PrintAttributes attrs = new PrintAttributes.Builder().setMediaSize(PrintAttributes.MediaSize.ISO_A4).build();
                pm.print(name, ad, attrs);
            });
        }

        @JavascriptInterface public void saveFile(String name, String mime, String content) {
            ui.post(() -> {
                String safe = name == null ? "DiemDanh.csv" : name.replaceAll("[\\\\/:*?\"<>|]", "_");
                byte[] data = (content == null ? "" : content).getBytes(StandardCharsets.UTF_8);
                try {
                    if (Build.VERSION.SDK_INT >= 29) {
                        ContentValues v = new ContentValues();
                        v.put(MediaStore.Downloads.DISPLAY_NAME, safe);
                        v.put(MediaStore.Downloads.MIME_TYPE, mime == null ? "text/csv" : mime);
                        Uri uri = getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, v);
                        if (uri != null) {
                            try (OutputStream os = getContentResolver().openOutputStream(uri)) { if (os != null) os.write(data); }
                            toast("Đã lưu vào thư mục Tải xuống: " + safe);
                        }
                    }
                    File dir = new File(getCacheDir(), "exports");
                    if (!dir.exists()) dir.mkdirs();
                    File f = new File(dir, safe);
                    try (FileOutputStream fo = new FileOutputStream(f)) { fo.write(data); }
                    Uri u = FileProvider.getUriForFile(MainActivity.this, "vn.msnghi.diemdanh.files", f);
                    Intent i = new Intent(Intent.ACTION_SEND);
                    i.setType(mime == null ? "text/csv" : mime);
                    i.putExtra(Intent.EXTRA_STREAM, u);
                    i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                    startActivity(Intent.createChooser(i, "Gửi / lưu file Excel…"));
                } catch (Exception e) {
                    toast("Chưa lưu được file: " + e.getMessage());
                }
            });
        }

        @JavascriptInterface public boolean hasSpeech() { return SpeechRecognizer.isRecognitionAvailable(MainActivity.this); }

        @JavascriptInterface public void startSpeech(String lang) { ui.post(() -> startListening(lang)); }

        @JavascriptInterface public void stopSpeech() { ui.post(() -> stopListening(false)); }
    }
}
