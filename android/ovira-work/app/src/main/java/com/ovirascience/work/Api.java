package com.ovirascience.work;

import android.content.Context;
import android.os.Build;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import org.json.JSONException;
import org.json.JSONObject;

/** Talks to the Ovira server. The sign-in token stays here and never reaches the screen's code. */
final class Api {
    static final class Reply {
        final int status;
        final JSONObject json;
        Reply(int status, JSONObject json) { this.status = status; this.json = json; }
        boolean ok() { return status >= 200 && status < 300; }
        JSONObject data() { JSONObject data = json.optJSONObject("data"); return data == null ? new JSONObject() : data; }
    }

    private static final int LARGEST_REPLY = 4 * 1024 * 1024;
    private final Context context;
    private final Store store;

    Api(Context context) {
        this.context = context.getApplicationContext();
        this.store = new Store(context);
    }

    /** Adds what the server needs to recognise the phone and show its lock in the panel. */
    JSONObject withPhone(JSONObject data) throws JSONException {
        return data.put("device", store.device()).put("model", (Build.MANUFACTURER + " " + Build.MODEL).trim())
            .put("appVersion", version()).put("lock", PhoneLock.state(context));
    }

    private String version() {
        try { return context.getPackageManager().getPackageInfo(context.getPackageName(), 0).versionName; }
        catch (Exception error) { return "?"; }
    }

    Reply get(String resource) { return send("GET", resource, null, ""); }
    Reply post(String resource, JSONObject data) { return send("POST", resource, data.toString().getBytes(StandardCharsets.UTF_8), "application/json"); }
    Reply audio(String query, byte[] bytes) { return send("POST", "audio?" + query, bytes, "application/octet-stream"); }

    Reply upload(String resource, byte[] bytes) { return send("POST", resource, bytes, "application/octet-stream"); }

    private Reply send(String method, String resource, byte[] bytes, String type) {
        String token = store.token();
        HttpURLConnection connection = null;
        try {
            connection = (HttpURLConnection) new URL(Place.server(context) + "/api/staff/" + resource).openConnection();
            connection.setRequestMethod(method);
            connection.setConnectTimeout(15000);
            connection.setReadTimeout(30000);
            connection.setInstanceFollowRedirects(false); // The token must never follow a redirect elsewhere.
            connection.setUseCaches(false);
            connection.setRequestProperty("User-Agent", "OviraWork/" + version());
            if (!token.isEmpty()) connection.setRequestProperty("Authorization", "Bearer " + token);
            if (bytes != null) {
                connection.setDoOutput(true);
                connection.setRequestProperty("Content-Type", type);
                connection.setFixedLengthStreamingMode(bytes.length);
                try (OutputStream out = connection.getOutputStream()) { out.write(bytes); }
            }
            int status = connection.getResponseCode();
            String text = read(status >= 400 ? connection.getErrorStream() : connection.getInputStream());
            JSONObject json;
            try { json = new JSONObject(text); }
            catch (JSONException notJson) { json = error("The server is not answering properly. Try again in a minute."); status = status < 400 ? 502 : status; }
            // Signed out by the server: blocked phone, new password or an old session.
            if (status == 401 && token.equals(store.token())) signedOut();
            return new Reply(status, json);
        } catch (IOException offline) {
            return new Reply(0, error("No internet. Check the connection and try again."));
        } finally {
            if (connection != null) connection.disconnect();
        }
    }

    private void signedOut() {
        store.token("");
        store.onShift(false);
        store.recording(false, false, false);
        store.locate(false);
        Recorder.update(context);
        ShiftService.update(context);
    }

    static JSONObject error(String message) {
        try { return new JSONObject().put("error", message); } catch (JSONException impossible) { return new JSONObject(); }
    }

    private static String read(InputStream in) throws IOException {
        if (in == null) return "";
        try (InputStream stream = in) {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buffer = new byte[16384];
            for (int count; (count = stream.read(buffer)) != -1;) {
                out.write(buffer, 0, count);
                if (out.size() > LARGEST_REPLY) throw new IOException("Reply is too large");
            }
            return out.toString("UTF-8");
        }
    }
}
