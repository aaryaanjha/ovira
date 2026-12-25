package com.ovirascience.work;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.NotificationManager;
import android.app.role.RoleManager;
import android.content.Intent;
import android.content.pm.ActivityInfo;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.telecom.TelecomManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import java.io.ByteArrayInputStream;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * The app's one screen. Its layout is a page inside the app (assets/app.html) that cannot load
 * anything from the internet; it asks for data through the Bridge below, and only for the resources
 * listed there.
 */
public final class MainActivity extends Activity {
    private static final String PAGE = "file:///android_asset/app.html";
    private static final Set<String> RESOURCES = new HashSet<>(Arrays.asList("policy", "shift", "client", "call", "result", "whatsapp", "sms", "mail", "mic", "logout", "overview", "remark", "deal-closed", "gps", "files", "file", "remarks", "visits", "tasks", "socials", "office", "history"));
    private static final int ASK_ROLE = 1, ASK_PERMISSIONS = 2, ASK_MICROPHONE = 3, ASK_LOCATION = 4, ASK_LOCATION_ALWAYS = 5;
    private static MainActivity open;
    private static boolean visible;
    private WebView web;

    static boolean visible() { return visible; }
    static void refreshLock() { MainActivity screen = open; if (screen != null) screen.runOnUiThread(() -> PhoneLock.pin(screen)); }
    static void recordingChanged() { MainActivity screen = open; if (screen != null) screen.tell("recording", ""); }
    static void callEnded() { MainActivity screen = open; if (screen != null) screen.tell("callEnded", ""); }

    @SuppressLint("SetJavaScriptEnabled") // The page is part of this app and nothing else can load.
    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        open = this;
        // Phones stay upright; a tablet may be used either way.
        if (getResources().getConfiguration().smallestScreenWidthDp < 600) setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_PORTRAIT);
        web = new WebView(this);
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setAllowContentAccess(false);
        settings.setBlockNetworkLoads(true);
        settings.setSaveFormData(false);
        settings.setTextZoom(100);
        web.setLongClickable(false);
        web.setOnLongClickListener(view -> true); // No text menu with "Search" or "Share".
        web.setHapticFeedbackEnabled(false);
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) { return true; }
            @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                return PAGE.equals(request.getUrl().toString()) ? null
                    : new WebResourceResponse("text/plain", "utf-8", new ByteArrayInputStream(new byte[0]));
            }
        });
        web.addJavascriptInterface(new Bridge(), "Phone");
        setContentView(web);
        web.loadUrl(PAGE);
        askSetup();
        Place.check(this, () -> tell("resumed", ""));
    }

    @Override protected void onResume() {
        super.onResume();
        visible = true;
        PhoneLock.apply(this);
        PhoneLock.pin(this);
        Recorder.update(this);
        ShiftService.update(this);
        tell("resumed", "");
        String client = getIntent().getStringExtra("client");
        if (client != null) { getIntent().removeExtra("client"); tell("openClient", client); }
    }

    @Override protected void onPause() { visible = false; super.onPause(); }
    @Override protected void onNewIntent(Intent intent) { super.onNewIntent(intent); setIntent(intent); if (Intent.ACTION_DIAL.equals(intent.getAction())) tell("keypad", ""); }
    @Override protected void onDestroy() { if (open == this) open = null; web.destroy(); super.onDestroy(); }
    @Override public void onBackPressed() { tell("back", ""); }

    // ---- First start: become the phone app and get the permissions (a company-owned phone gets them silently) ----

    private void askSetup() {
        if (!PhoneLock.isSetUp(this)) {
            startActivityForResult(getSystemService(RoleManager.class).createRequestRoleIntent(RoleManager.ROLE_DIALER), ASK_ROLE);
            return;
        }
        if (Place.asks(this, ASK_ROLE)) return;
        List<String> missing = new ArrayList<>();
        if (PhoneLock.canCall(this)) for (String permission : PhoneLock.permissions()) if (checkSelfPermission(permission) != PackageManager.PERMISSION_GRANTED) missing.add(permission);
        if (Build.VERSION.SDK_INT >= 33 && !getSystemService(NotificationManager.class).areNotificationsEnabled()) missing.add("android.permission.POST_NOTIFICATIONS");
        if (!missing.isEmpty()) requestPermissions(missing.toArray(new String[0]), ASK_PERMISSIONS);
    }

    @Override protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        if (request == ASK_ROLE && result == RESULT_OK) askSetup();
        PhoneLock.pin(this);
        tell("resumed", "");
    }
    @Override public void onRequestPermissionsResult(int request, String[] permissions, int[] results) {
        // Android asks for "all the time" on its own, and only after location is allowed.
        if (request == ASK_LOCATION && Whereabouts.allowed(this) && !Whereabouts.allowedAlways(this)) requestPermissions(new String[] {Manifest.permission.ACCESS_BACKGROUND_LOCATION}, ASK_LOCATION_ALWAYS);
        Recorder.update(this);
        ShiftService.update(this);
        tell("resumed", "");
    }

    private void askLocation() {
        PhoneLock.allowLocation(this);
        if (!Whereabouts.allowed(this)) requestPermissions(new String[] {Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION}, ASK_LOCATION);
    }

    // ---- Between the page and the phone ----

    private void tell(String event, String value) {
        runOnUiThread(() -> web.evaluateJavascript("window.fromPhone&&fromPhone(" + JSONObject.quote(event) + "," + JSONObject.quote(value) + ")", null));
    }

    private void reply(int id, Api.Reply reply) {
        String json = JSONObject.quote(reply.json.toString()); // Quoted, so text from a client can never run as code.
        runOnUiThread(() -> { if (!isDestroyed()) web.evaluateJavascript("window.phoneReply&&phoneReply(" + id + "," + reply.status + "," + json + ")", null); });
    }

    private final class Bridge {
        private final Store store = new Store(MainActivity.this);
        private final Api api = new Api(MainActivity.this);

        @JavascriptInterface public String state() throws JSONException {
            return new JSONObject().put("signedIn", !store.token().isEmpty()).put("phoneApp", PhoneLock.isSetUp(MainActivity.this))
                .put("calls", PhoneLock.canCall(MainActivity.this))
                .put("mic", !Recorder.allowed(MainActivity.this) ? "blocked" : store.paused() ? "paused" : Recorder.recording() ? "on" : "off")
                .put("gps", !Whereabouts.allowed(MainActivity.this) ? "blocked" : store.locate() ? "on" : "off")
                .put("lock", PhoneLock.state(MainActivity.this)).toString();
        }

        @JavascriptInterface public String networks() throws JSONException { return Device.networks(MainActivity.this); }
        @JavascriptInterface public String join(String name, String password) { return Device.join(MainActivity.this, name, password); }
        @JavascriptInterface public void brightness(int percent) { runOnUiThread(() -> Device.brightness(MainActivity.this, percent)); }
        @JavascriptInterface public void map(String place) {
            if (!place.trim().isEmpty()) startActivity(new Intent(MainActivity.this, SearchActivity.class).putExtra("place", place.trim()));
        }
        @JavascriptInterface public void social(String url) {
            startActivity(new Intent(MainActivity.this, SearchActivity.class).putExtra("url", url));
        }
        @JavascriptInterface public String history() { return History.waiting(MainActivity.this); }
        @JavascriptInterface public void historySent(int count) { History.sent(MainActivity.this, count); }
        @JavascriptInterface public void search(String words) {
            if (!words.trim().isEmpty()) startActivity(new Intent(MainActivity.this, SearchActivity.class).putExtra("words", words.trim()));
        }

        /** Fetches a shared file and shows it. The page never holds its bytes. */
        @JavascriptInterface public void open(int id, String file) {
            App.WORK.execute(() -> {
                Api.Reply answer = api.get("file?id=" + Uri.encode(file));
                if (answer.ok()) {
                    FileActivity.content = answer.data().optString("data");
                    FileActivity.title = answer.data().optString("name");
                    FileActivity.type = answer.data().optString("type");
                    startActivity(new Intent(MainActivity.this, FileActivity.class));
                    answer = new Api.Reply(200, new JSONObject());
                }
                reply(id, answer);
            });
        }

        @JavascriptInterface public void setup() { runOnUiThread(MainActivity.this::askSetup); }

        @JavascriptInterface public void sync(int id) { App.WORK.execute(() -> reply(id, Sync.run(MainActivity.this))); }

        @JavascriptInterface public void login(int id, String username, String password, String code) {
            App.WORK.execute(() -> {
                try {
                    Api.Reply answer = api.post("login", api.withPhone(new JSONObject().put("username", username).put("password", password).put("code", code)));
                    if (answer.ok()) {
                        store.token(answer.data().getString("token"));
                        reply(id, new Api.Reply(200, new JSONObject().put("data", true)));
                    } else reply(id, answer);
                } catch (JSONException error) { reply(id, new Api.Reply(0, Api.error("Something went wrong. Try again."))); }
            });
        }

        @JavascriptInterface public void send(int id, String method, String resource, String query, String body) {
            App.WORK.execute(() -> {
                if (!RESOURCES.contains(resource)) { reply(id, new Api.Reply(0, Api.error("Not allowed."))); return; }
                try {
                    if (resource.equals("mic")) microphone(new JSONObject(body).optString("action"));
                    // Taking the yes back counts at once, also without internet.
                    Api.Reply answer = "GET".equals(method) ? api.get(resource + (query.isEmpty() ? "" : "?id=" + Uri.encode(query)))
                        : api.post(resource, new JSONObject(body));
                    if (resource.equals("gps") && answer.ok() && new JSONObject(body).optString("action").equals("agree")) runOnUiThread(MainActivity.this::askLocation);
                    if (resource.equals("sms") && answer.ok()) Texts.sendWaiting(MainActivity.this);
                    if (resource.equals("call") && answer.ok()) {
                        String problem = DirectCalls.dial(MainActivity.this, answer.data().optString("id"), answer.data().optString("name"));
                        if (!problem.isEmpty()) answer = new Api.Reply(0, Api.error(problem));
                    }
                    if (resource.equals("logout")) { store.token(""); store.onShift(false); store.recording(false, false, false); store.locate(false); Recorder.update(MainActivity.this); ShiftService.update(MainActivity.this); }
                    reply(id, answer);
                } catch (JSONException error) { reply(id, new Api.Reply(0, Api.error("Something went wrong. Try again."))); }
            });
        }

        /** Agreeing turns the microphone on for the shift. There is no pause or withdraw from here. */
        private void microphone(String action) {
            if (action.equals("agree")) runOnUiThread(() -> {
                PhoneLock.allowRecording(MainActivity.this);
                if (!Recorder.allowed(MainActivity.this)) requestPermissions(PhoneLock.recordingPermissions(), ASK_MICROPHONE);
            });
            Recorder.update(MainActivity.this);
            ShiftService.update(MainActivity.this);
        }

        /** The keypad. Checked here, not only on the page: nothing but an emergency number can be dialled. */
        @JavascriptInterface public String emergency(String number) {
            if (!PhoneLock.canCall(MainActivity.this)) return "This tablet cannot make calls. Use a phone.";
            if (!Numbers.isEmergency(number)) return "Only emergency numbers can be dialled here.";
            try {
                getSystemService(TelecomManager.class).placeCall(Uri.fromParts("tel", Numbers.digits(number), null), new Bundle());
                return "";
            } catch (SecurityException error) { return "Allow phone calls first, then try again."; }
        }
    }
}
