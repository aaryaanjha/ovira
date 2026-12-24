package com.ovirascience.work;

import android.app.Notification;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import android.telephony.SmsManager;
import android.telephony.SubscriptionInfo;
import android.telephony.SubscriptionManager;
import android.util.Log;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * SMS on this phone's own SIM. The server hands over the messages to send, one time each, and gets
 * every message that arrives. Android's own message store stays empty, so no number is kept or shown.
 */
final class Texts {
    /** Messages with parts that are still on their way: how many, or below zero once one failed. */
    private static final Map<String, Integer> SENDING = new ConcurrentHashMap<>();

    private Texts() {}

    static void sendWaiting(Context context) {
        Context app = context.getApplicationContext();
        if (!new Store(app).sim() || !PhoneLock.canCall(app)) return;
        App.CALLS.execute(() -> {
            JSONArray waiting = new Api(app).post("sms-take", new JSONObject()).json.optJSONArray("data");
            for (int i = 0; waiting != null && i < waiting.length(); i++) {
                JSONObject message = waiting.optJSONObject(i);
                if (message != null) send(app, message.optString("id"), message.optString("number"), message.optString("text"));
            }
        });
    }

    private static void send(Context context, String id, String number, String text) {
        try {
            SmsManager sms = manager(context);
            ArrayList<String> parts = sms.divideMessage(text);
            ArrayList<PendingIntent> sent = new ArrayList<>();
            for (int i = 0; i < parts.size(); i++) sent.add(PendingIntent.getBroadcast(context, (id + i).hashCode(),
                new Intent(context, SmsSentReceiver.class).putExtra("id", id), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_ONE_SHOT));
            expect(id, parts.size());
            sms.sendMultipartTextMessage(number, null, parts, sent, null);
        } catch (RuntimeException error) {
            Log.w("OviraWork", "An SMS could not be sent: " + error.getClass().getSimpleName()); // Without its text or number.
            finished(context, id, false);
        }
    }

    @SuppressWarnings("deprecation") // The newer way needs Android 12.
    private static SmsManager manager(Context context) {
        int sim = SubscriptionManager.getDefaultSmsSubscriptionId();
        if (sim == SubscriptionManager.INVALID_SUBSCRIPTION_ID) {
            // With two SIMs and no default Android would ask in a window. Take the first one, like calls do.
            List<SubscriptionInfo> sims = context.getSystemService(SubscriptionManager.class).getActiveSubscriptionInfoList();
            if (sims != null && !sims.isEmpty()) sim = sims.get(0).getSubscriptionId();
        }
        return Build.VERSION.SDK_INT >= 31 ? context.getSystemService(SmsManager.class).createForSubscriptionId(sim) : SmsManager.getSmsManagerForSubscriptionId(sim);
    }

    static void expect(String id, int parts) { SENDING.put(id, parts); }

    /** One part left the phone, or did not. The message counts as sent only when every part did. */
    static synchronized void partSent(Context context, String id, boolean ok) {
        int left = SENDING.getOrDefault(id, 1);
        if (left <= 0) return; // Already reported as failed.
        if (!ok) { finished(context, id, false); SENDING.put(id, 0); }
        else if (left == 1) finished(context, id, true);
        else SENDING.put(id, left - 1);
    }

    private static void finished(Context context, String id, boolean ok) {
        SENDING.remove(id);
        new Store(context).addReport(id + "|sms|" + (ok ? 1 : 0));
        App.CALLS.execute(() -> { DirectCalls.sendReports(context); MainActivity.callEnded(); });
    }

    /** Kept only until the server has it. This is the one place where a number waits on the phone, in the app's own storage. */
    static void received(Context context, String number, String text) {
        try {
            new Store(context).addSms(new JSONObject().put("id", UUID.randomUUID().toString()).put("number", number).put("text", text).toString());
        } catch (JSONException impossible) { return; }
        deliver(context);
    }

    static synchronized void deliver(Context context) {
        Store store = new Store(context);
        for (String saved : store.sms()) {
            try {
                Api.Reply answer = new Api(context).post("sms-in", new JSONObject(saved));
                if (answer.ok() || answer.status == 400) store.removeSms(saved);
                else return;
                if (answer.data().optBoolean("known")) announce(context);
            } catch (JSONException broken) { store.removeSms(saved); }
        }
    }

    private static void announce(Context context) {
        PendingIntent open = PendingIntent.getActivity(context, 1, new Intent(context, MainActivity.class), PendingIntent.FLAG_IMMUTABLE);
        context.getSystemService(NotificationManager.class).notify("sms", App.NOTE_CLIENT, new Notification.Builder(context, App.CHANNEL_CLIENTS)
            .setSmallIcon(R.drawable.ic_notify).setContentTitle("New SMS from a client").setContentText("Open the app to read it.")
            .setContentIntent(open).setAutoCancel(true).setCategory(Notification.CATEGORY_MESSAGE).build());
        MainActivity.callEnded();
    }
}
