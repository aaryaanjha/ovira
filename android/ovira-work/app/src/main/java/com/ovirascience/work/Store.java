package com.ovirascience.work;

import android.content.Context;
import android.content.SharedPreferences;
import android.util.Base64;
import java.security.SecureRandom;
import java.util.HashSet;
import java.util.Set;

/** The few things kept on the phone. Never a client's name, number, address or message. */
final class Store {
    private final SharedPreferences saved;

    Store(Context context) {
        saved = context.getApplicationContext().getSharedPreferences("work", Context.MODE_PRIVATE);
    }

    /** A random secret made once, so the server can recognise this phone. */
    synchronized String device() {
        String secret = saved.getString("device", "");
        if (secret.isEmpty()) {
            byte[] bytes = new byte[32];
            new SecureRandom().nextBytes(bytes);
            secret = Base64.encodeToString(bytes, Base64.URL_SAFE | Base64.NO_PADDING | Base64.NO_WRAP);
            saved.edit().putString("device", secret).commit();
        }
        return secret;
    }

    String token() { return saved.getString("token", ""); }
    void token(String value) { saved.edit().putString("token", value).apply(); }

    /** Numbers that may ring this phone, as their last ten digits. */
    Set<String> allowed() { return new HashSet<>(saved.getStringSet("allowed", new HashSet<>())); }
    void allowed(Set<String> numbers) { saved.edit().putStringSet("allowed", new HashSet<>(numbers)).apply(); }

    boolean onShift() { return saved.getBoolean("shift", false); }
    void onShift(boolean value) { saved.edit().putBoolean("shift", value).apply(); }

    boolean locked() { return saved.getBoolean("locked", true); }
    void locked(boolean value) { saved.edit().putBoolean("locked", value).apply(); }

    /** Clients already announced with a notification, by their ID. */
    Set<String> announced() { return new HashSet<>(saved.getStringSet("announced", new HashSet<>())); }
    void announced(Set<String> ids) { saved.edit().putStringSet("announced", new HashSet<>(ids)).apply(); }

    /** Until when the phone should pick up by itself, because the person just pressed Call. */
    long expectCallUntil() { return saved.getLong("expect", 0); }
    void expectCallUntil(long time) { saved.edit().putLong("expect", time).commit(); }

    /** After an emergency call the emergency services may ring back from any number. */
    long openLineUntil() { return saved.getLong("openLine", 0); }
    void openLineUntil(long time) { saved.edit().putLong("openLine", time).commit(); }
}
