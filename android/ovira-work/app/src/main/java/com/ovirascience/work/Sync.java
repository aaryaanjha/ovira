package com.ovirascience.work;

import android.app.Notification;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import java.util.HashSet;
import java.util.Set;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** Fetches the home screen's data and carries out what the owner decided: shift, lock, allowed numbers. */
final class Sync {
    private Sync() {}

    static Api.Reply run(Context context) {
        Store store = new Store(context);
        Api api = new Api(context);
        CallHistory.clear(context);
        try {
            boolean signedIn = !store.token().isEmpty();
            // Before sign-in only the phone's own state is asked, so an owner can still unlock it.
            Api.Reply reply = api.post(signedIn ? "sync" : "device", api.withPhone(new JSONObject()));
            if (!reply.ok()) return reply;
            JSONObject data = reply.data();
            JSONObject phone = signedIn ? data.optJSONObject("phone") : data;
            if (phone != null) PhoneLock.follow(context, phone.optBoolean("locked", true), phone.optBoolean("released", false));
            if (signedIn) {
                store.allowed(keys(data.optJSONArray("allowedNumbers")));
                JSONObject shift = data.optJSONObject("shift");
                store.onShift(shift != null && shift.optBoolean("on"));
                ShiftService.update(context);
                announce(context, store, data.optJSONArray("newClients"));
            }
            return reply;
        } catch (JSONException error) {
            return new Api.Reply(0, Api.error("Something went wrong. Try again."));
        }
    }

    static Set<String> keys(JSONArray numbers) {
        Set<String> keys = new HashSet<>();
        for (int i = 0; numbers != null && i < numbers.length(); i++) {
            String key = Numbers.key(numbers.optString(i));
            if (key.length() == 10) keys.add(key);
        }
        return keys;
    }

    private static void announce(Context context, Store store, JSONArray clients) {
        Set<String> known = store.announced(), waiting = new HashSet<>();
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        for (int i = 0; clients != null && i < clients.length(); i++) {
            JSONObject client = clients.optJSONObject(i);
            if (client == null) continue;
            String id = client.optString("id");
            waiting.add(id);
            if (known.contains(id)) continue;
            PendingIntent open = PendingIntent.getActivity(context, id.hashCode(), new Intent(context, MainActivity.class).putExtra("client", id),
                PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
            manager.notify(id, App.NOTE_CLIENT, new Notification.Builder(context, App.CHANNEL_CLIENTS)
                .setSmallIcon(R.drawable.ic_notify).setContentTitle("New client for you")
                .setContentText("Open the app and call them now.").setContentIntent(open).setAutoCancel(true)
                .setCategory(Notification.CATEGORY_REMINDER).build());
        }
        for (String id : known) if (!waiting.contains(id)) manager.cancel(id, App.NOTE_CLIENT);
        store.announced(waiting);
    }
}
