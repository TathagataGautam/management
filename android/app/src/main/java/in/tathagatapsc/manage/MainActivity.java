package in.tathagatapsc.manage;

import android.Manifest;
import android.app.Activity;
import android.app.AlertDialog;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.ContentValues;
import android.content.IntentFilter;
import android.content.pm.PackageManager;
import android.os.Environment;
import android.provider.MediaStore;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Message;
import android.util.Base64;
import android.telephony.SmsManager;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.graphics.Color;
import android.os.Handler;
import android.os.Looper;

import java.io.File;
import java.io.FileOutputStream;
import java.util.ArrayList;

/**
 * Tathagata PSC Academy Manage — management.tathagatapsc.in ka app.
 * Website hi app me khulti hai; farq sirf itna hai ki admission /
 * fees / reminder ka SMS is phone ke SIM se apne aap chala jata
 * hai (koi SMS recharge/gateway nahi). Website JS bridge:
 *   window.AndroidSms.sendSms(queueId, mobile, message)
 * SMS gaya ya nahi, jawab website ko wapas milta hai:
 *   window.__smsResult(queueId, true/false, error)
 */
public class MainActivity extends Activity {
    private static final String HOME = "https://management.tathagatapsc.in/";
    private static final String SMS_SENT = "in.tathagatapsc.manage.SMS_SENT";
    private static final int REQ_SMS = 101;
    private static final int REQ_FILE = 102;

    private WebView web;
    private ImageView splashView;
    private long splashStart;
    private ValueCallback<Uri[]> fileCallback;
    private String pendingId, pendingMobile, pendingMessage;
    private int smsRequestCode = 1000;
    private BroadcastReceiver smsReceiver;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        web = new WebView(this);
        // Splash screen: safed background par academy logo, page load
        // hote hi fade hokar hat jata hai (kam se kam ~1 second).
        FrameLayout root = new FrameLayout(this);
        root.addView(web, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT));
        splashView = new ImageView(this);
        splashView.setImageResource(R.drawable.splash);
        splashView.setScaleType(ImageView.ScaleType.CENTER_INSIDE);
        splashView.setBackgroundColor(Color.WHITE);
        int pad = (int) (24 * getResources().getDisplayMetrics().density);
        splashView.setPadding(pad, pad, pad, pad);
        root.addView(splashView, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT));
        splashStart = System.currentTimeMillis();
        setContentView(root);
        // Safety: page kisi wajah se load na ho to bhi splash atke nahi
        new Handler(Looper.getMainLooper()).postDelayed(this::hideSplash, 4000);

        WebSettings st = web.getSettings();
        st.setJavaScriptEnabled(true);
        st.setDomStorageEnabled(true);
        st.setDatabaseEnabled(true);
        st.setLoadWithOverviewMode(true);
        st.setUseWideViewPort(true);
        st.setSupportZoom(false);
        st.setBuiltInZoomControls(false);
        st.setMediaPlaybackRequiresUserGesture(false);
        // target=_blank wale link (WhatsApp aadi) ke liye — bina iske
        // WebView me wo link dabane par kuchh hota hi nahi tha
        st.setSupportMultipleWindows(true);
        st.setJavaScriptCanOpenWindowsAutomatically(true);
        st.setUserAgentString(st.getUserAgentString() + " TathagataManageApp/1.6");

        web.addJavascriptInterface(new SmsBridge(), "AndroidSms");
        web.setWebViewClient(new WebViewClient() {
            @Override
            public void onPageFinished(WebView view, String url) {
                long wait = Math.max(0, 1000 - (System.currentTimeMillis() - splashStart));
                new Handler(Looper.getMainLooper()).postDelayed(
                        MainActivity.this::hideSplash, wait);
            }
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest req) {
                String url = req.getUrl().toString();
                if (url.startsWith("https://management.tathagatapsc.in")
                        || url.startsWith("https://manage.tathagatapsc.in")) return false;
                openExternal(url);
                return true;
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            // Naye panne wala link (target=_blank / window.open):
            // WhatsApp, call, bahar ke link bahar ke app me khulein
            @Override
            public boolean onCreateWindow(WebView view, boolean isDialog,
                                          boolean isUserGesture, Message resultMsg) {
                WebView temp = new WebView(view.getContext());
                temp.setWebViewClient(new WebViewClient() {
                    @Override
                    public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest req) {
                        openExternal(req.getUrl().toString());
                        return true;
                    }
                });
                WebView.WebViewTransport transport =
                        (WebView.WebViewTransport) resultMsg.obj;
                transport.setWebView(temp);
                resultMsg.sendToTarget();
                return true;
            }

            // Logo/photo upload ke liye file chooser
            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> cb,
                                             FileChooserParams params) {
                if (fileCallback != null) fileCallback.onReceiveValue(null);
                fileCallback = cb;
                Intent i = new Intent(Intent.ACTION_GET_CONTENT);
                i.setType("image/*");
                i.addCategory(Intent.CATEGORY_OPENABLE);
                try {
                    startActivityForResult(Intent.createChooser(i, "फ़ोटो चुनिए"), REQ_FILE);
                } catch (Exception e) {
                    fileCallback = null;
                    return false;
                }
                return true;
            }
        });

        smsReceiver = new BroadcastReceiver() {
            @Override
            public void onReceive(Context ctx, Intent intent) {
                String id = intent.getStringExtra("queue_id");
                int code = getResultCode();
                if (code == Activity.RESULT_OK) {
                    report(id, true, "");
                } else {
                    String err = code == SmsManager.RESULT_ERROR_NO_SERVICE
                            ? "नेटवर्क नहीं है" : "SMS नहीं गया (कोड " + code + ")";
                    report(id, false, err);
                }
            }
        };
        IntentFilter filter = new IntentFilter(SMS_SENT);
        if (Build.VERSION.SDK_INT >= 33) {
            registerReceiver(smsReceiver, filter, Context.RECEIVER_NOT_EXPORTED);
        } else {
            registerReceiver(smsReceiver, filter);
        }

        if (savedInstanceState != null) {
            web.restoreState(savedInstanceState);
        } else {
            web.loadUrl(HOME);
        }
        // Pehli baar SMS permission maango taaki auto SMS chal sake
        if (checkSelfPermission(Manifest.permission.SEND_SMS)
                != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[]{Manifest.permission.SEND_SMS}, REQ_SMS);
        }
    }

    private void hideSplash() {
        if (splashView == null || splashView.getVisibility() != ImageView.VISIBLE) return;
        splashView.animate().alpha(0f).setDuration(400).withEndAction(() -> {
            splashView.setVisibility(ImageView.GONE);
        }).start();
    }

    private void openExternal(String url) {
        // WhatsApp / SMS / call / bahar ke link bahar ke app me khulein
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url)));
        } catch (Exception e) {
            Toast.makeText(this, "लिंक नहीं खुला", Toast.LENGTH_SHORT).show();
        }
    }

    public class SmsBridge {
        @JavascriptInterface
        public boolean isApp() { return true; }

        @JavascriptInterface
        public boolean smsPermission() {
            return checkSelfPermission(Manifest.permission.SEND_SMS)
                    == PackageManager.PERMISSION_GRANTED;
        }

        @JavascriptInterface
        public void requestSmsPermission() {
            runOnUiThread(() -> {
                if (checkSelfPermission(Manifest.permission.SEND_SMS)
                        != PackageManager.PERMISSION_GRANTED) {
                    requestPermissions(
                            new String[]{Manifest.permission.SEND_SMS}, REQ_SMS);
                }
            });
        }

        @JavascriptInterface
        public void sendSms(final String queueId, final String mobile,
                            final String message) {
            runOnUiThread(() -> doSendSms(queueId, mobile, message));
        }

        // WebView me navigator.share nahi hota — share sheet yahan se khulti hai
        @JavascriptInterface
        public void shareText(final String text) {
            runOnUiThread(() -> {
                Intent i = new Intent(Intent.ACTION_SEND);
                i.setType("text/plain");
                i.putExtra(Intent.EXTRA_TEXT, text);
                startActivity(Intent.createChooser(i, "साझा कीजिए"));
            });
        }

        @JavascriptInterface
        public boolean shareFile(final String base64, final String filename,
                                 final String mime) {
            try {
                String name = new File(filename).getName();
                File dir = new File(getCacheDir(), "shared");
                if (!dir.exists()) dir.mkdirs();
                File f = new File(dir, name);
                FileOutputStream out = new FileOutputStream(f);
                out.write(Base64.decode(base64, Base64.DEFAULT));
                out.close();
                Uri uri = Uri.parse("content://in.tathagatapsc.manage.files/" + name);
                runOnUiThread(() -> {
                    Intent i = new Intent(Intent.ACTION_SEND);
                    i.setType(mime != null && !mime.isEmpty() ? mime : "image/png");
                    i.putExtra(Intent.EXTRA_STREAM, uri);
                    i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                    startActivity(Intent.createChooser(i, "साझा कीजिए"));
                });
                return true;
            } catch (Exception e) {
                return false;
            }
        }

        // Download: chhavi seedha phone ke Downloads me sahajo
        // (share sheet nahi). Android 10+ par MediaStore se bina
        // permission ke ho jata hai; purane par app ke bahari
        // Downloads folder me.
        @JavascriptInterface
        public boolean saveFile(final String base64, final String filename,
                                final String mime) {
            try {
                String name = new File(filename).getName();
                byte[] bytes = Base64.decode(base64, Base64.DEFAULT);
                String type = mime != null && !mime.isEmpty() ? mime : "image/jpeg";
                if (Build.VERSION.SDK_INT >= 29) {
                    ContentValues values = new ContentValues();
                    values.put(MediaStore.Downloads.DISPLAY_NAME, name);
                    values.put(MediaStore.Downloads.MIME_TYPE, type);
                    values.put(MediaStore.Downloads.RELATIVE_PATH,
                            Environment.DIRECTORY_DOWNLOADS);
                    Uri uri = getContentResolver().insert(
                            MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
                    if (uri == null) return false;
                    java.io.OutputStream out =
                            getContentResolver().openOutputStream(uri);
                    if (out == null) return false;
                    out.write(bytes);
                    out.close();
                } else {
                    File dir = getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS);
                    if (dir == null) return false;
                    if (!dir.exists()) dir.mkdirs();
                    FileOutputStream out = new FileOutputStream(new File(dir, name));
                    out.write(bytes);
                    out.close();
                }
                runOnUiThread(() -> Toast.makeText(MainActivity.this,
                        "छवि Downloads में सहेज दी गई है।",
                        Toast.LENGTH_SHORT).show());
                return true;
            } catch (Exception e) {
                return false;
            }
        }
    }

    private void doSendSms(String queueId, String mobile, String message) {
        if (mobile == null || mobile.trim().isEmpty()
                || message == null || message.trim().isEmpty()) {
            report(queueId, false, "मोबाइल नंबर या संदेश खाली है");
            return;
        }
        if (checkSelfPermission(Manifest.permission.SEND_SMS)
                != PackageManager.PERMISSION_GRANTED) {
            pendingId = queueId; pendingMobile = mobile; pendingMessage = message;
            requestPermissions(new String[]{Manifest.permission.SEND_SMS}, REQ_SMS);
            return;
        }
        try {
            SmsManager sms = Build.VERSION.SDK_INT >= 31
                    ? getSystemService(SmsManager.class)
                    : SmsManager.getDefault();
            ArrayList<String> parts = sms.divideMessage(message);
            ArrayList<PendingIntent> sentIntents = new ArrayList<>();
            for (int i = 0; i < parts.size(); i++) {
                Intent intent = new Intent(SMS_SENT)
                        .setPackage(getPackageName())
                        .putExtra("queue_id", queueId);
                int flags = PendingIntent.FLAG_CANCEL_CURRENT
                        | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0);
                // Har SMS ka alag request code — ek SMS ka jawab
                // doosre ke queue_id se na takraye. Sirf aakhri
                // hisse par jawab chahiye; baaki par khali intent
                sentIntents.add(i == parts.size() - 1
                        ? PendingIntent.getBroadcast(this, ++smsRequestCode, intent, flags)
                        : null);
            }
            if (parts.size() == 1) {
                sms.sendTextMessage(mobile, null, message, sentIntents.get(0), null);
            } else {
                sms.sendMultipartTextMessage(mobile, null, parts, sentIntents, null);
            }
        } catch (Exception e) {
            report(queueId, false, String.valueOf(e.getMessage()));
        }
    }

    private void report(final String queueId, final boolean ok, final String err) {
        if (queueId == null) return;
        runOnUiThread(() -> {
            String js = "window.__smsResult && window.__smsResult("
                    + jsString(queueId) + "," + ok + "," + jsString(err) + ")";
            web.evaluateJavascript(js, null);
        });
    }

    private static String jsString(String s) {
        if (s == null) return "''";
        return "'" + s.replace("\\", "\\\\").replace("'", "\\'")
                .replace("\n", "\\n").replace("\r", "") + "'";
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions,
                                           int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode != REQ_SMS) return;
        boolean granted = grantResults.length > 0
                && grantResults[0] == PackageManager.PERMISSION_GRANTED;
        if (granted) {
            if (pendingId != null) {
                String id = pendingId, mob = pendingMobile, msg = pendingMessage;
                pendingId = pendingMobile = pendingMessage = null;
                doSendSms(id, mob, msg);
            }
            // Auto SMS band hai — anumati milne par bhi koi SMS
            // apne aap nahi jayega, sirf button dabane par jayega.
        } else {
            if (pendingId != null) {
                report(pendingId, false, "SMS की अनुमति नहीं मिली");
                pendingId = pendingMobile = pendingMessage = null;
            }
            new AlertDialog.Builder(this)
                    .setTitle("SMS की अनुमति")
                    .setMessage("SMS की अनुमति नहीं मिली, इसलिए बटन दबाकर भेजा गया SMS भी "
                            + "SIM से नहीं जाएगा। कृपया फ़ोन की सेटिंग्स > ऐप्स > "
                            + "Tathagata PSC Academy Manage > अनुमतियाँ में SMS चालू कर दीजिए।")
                    .setPositiveButton("समझ गया", null)
                    .show();
        }
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == REQ_FILE && fileCallback != null) {
            Uri[] result = null;
            if (resultCode == Activity.RESULT_OK && data != null && data.getData() != null) {
                result = new Uri[]{data.getData()};
            }
            fileCallback.onReceiveValue(result);
            fileCallback = null;
        }
    }

    @Override
    public void onBackPressed() {
        if (web.canGoBack()) web.goBack();
        else super.onBackPressed();
    }

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        super.onSaveInstanceState(outState);
        web.saveState(outState);
    }

    @Override
    protected void onDestroy() {
        if (smsReceiver != null) {
            try { unregisterReceiver(smsReceiver); } catch (Exception ignored) { }
        }
        super.onDestroy();
    }
}
