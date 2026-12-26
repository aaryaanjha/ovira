package com.ovirascience.work;

import android.content.Context;
import android.content.SharedPreferences;
import android.os.UserManager;
import android.util.Base64;
import java.security.SecureRandom;
import java.util.HashSet;
import java.util.Set;

/** The few things kept on the phone. No client's name or address; an arrived SMS only until the server has it. */
final class Store {
    /**
     * After a restart Android keeps everything locked away until the screen PIN is entered once. Until
     * then only "early" can be read. It holds nothing but whether calls may ring.
     */
    private final SharedPreferences saved, early;
    private final boolean unlocked;

    Store(Context context) {
        unlocked = context.getSystemService(UserManager.class).isUserUnlocked();
        early = context.getApplicationContext().createDeviceProtectedStorageContext().getSharedPreferences("early", Context.MODE_PRIVATE);
        saved = unlocked ? context.getApplicationContext().getSharedPreferences("work", Context.MODE_PRIVATE) : early;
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

    boolean onShift() { return saved.getBoolean("shift", false); }
    /** A pause lasts until the person resumes, or the shift ends. */
    void onShift(boolean value) {
        SharedPreferences.Editor change = saved.edit().putBoolean("shift", value);
        if (!value) change.remove("paused");
        change.apply();
    }

    // ---- Recording: the owner's switches, this person's yes, and their pause ----

    boolean recordCalls() { return saved.getBoolean("recordCalls", false); }
    boolean recordShift() { return saved.getBoolean("recordShift", false); }
    boolean agreed() { return saved.getBoolean("agreed", false); }
    void recording(boolean calls, boolean shift, boolean agreed) {
        saved.edit().putBoolean("recordCalls", calls).putBoolean("recordShift", shift).putBoolean("agreed", agreed).apply();
    }
    boolean paused() { return saved.getBoolean("paused", false); }
    void paused(boolean value) { saved.edit().putBoolean("paused", value).apply(); }

    // ---- Location: the owner's switch and this person's yes, and places the server does not have yet ----

    boolean locate() { return saved.getBoolean("locate", false); }
    void locate(boolean value) {
        SharedPreferences.Editor change = saved.edit().putBoolean("locate", value);
        if (!value) change.remove("places");
        change.apply();
    }
    Set<String> places() { return new HashSet<>(saved.getStringSet("places", new HashSet<>())); }
    /** About three days without internet fit; after that new places are dropped. */
    void addPlace(String place) { if (places().size() < 1000) change("places", place, true); }
    void removePlaces(java.util.Collection<String> sent) {
        synchronized (Store.class) {
            Set<String> all = places();
            all.removeAll(sent);
            saved.edit().putStringSet("places", all).commit();
        }
    }

    boolean locked() { return saved.getBoolean("locked", true); }
    void locked(boolean value) { saved.edit().putBoolean("locked", value).apply(); }

    /** The device is being given back: the lock is lifted, and ownership is dropped a little later (PhoneLock.release). */
    boolean releasing() { return saved.getBoolean("releasing", false); }
    void releasing(boolean value) { saved.edit().putBoolean("releasing", value).remove("releaseAt").remove("releaseBoot").apply(); }
    /** When the lock was lifted, on the clock since start-up, if that was in this start-up. Otherwise 0. */
    long releaseAt(int boot) { return saved.getInt("releaseBoot", -1) == boot ? saved.getLong("releaseAt", 0) : 0; }
    void releaseAt(int boot, long time) { saved.edit().putInt("releaseBoot", boot).putLong("releaseAt", time).apply(); }

    /** The owner gave the device back: what is on it is the holder's own again. A new lock ends this. */
    boolean givenBack() { return saved.getBoolean("givenBack", false); }
    void givenBack(boolean value) { saved.edit().putBoolean("givenBack", value).apply(); }

    /** Clients already announced with a notification, by their ID. */
    Set<String> announced() { return new HashSet<>(saved.getStringSet("announced", new HashSet<>())); }
    void announced(Set<String> ids) { saved.edit().putStringSet("announced", new HashSet<>(ids)).apply(); }

    /** Whether the server allows calls and SMS on this phone's SIM: only while it is approved and fully locked. */
    boolean sim() { return saved.getBoolean("sim", false); }
    void sim(boolean value) {
        saved.edit().putBoolean("sim", value).apply();
        if (unlocked && early.getBoolean("sim", false) != value) early.edit().putBoolean("sim", value).apply();
    }

    /** Results the server has not heard about yet: call ID, result and seconds, or SMS ID, "sms" and 1 or 0. */
    Set<String> reports() { return new HashSet<>(saved.getStringSet("reports", new HashSet<>())); }
    void addReport(String report) { changeReports(report, true); }
    void removeReport(String report) { changeReports(report, false); }
    private void changeReports(String report, boolean add) { change("reports", report, add); }

    /** SMS that arrived and are not on the server yet, usually for a second or two. */
    Set<String> sms() { return new HashSet<>(saved.getStringSet("sms", new HashSet<>())); }
    void addSms(String message) { change("sms", message, true); }
    void removeSms(String message) { change("sms", message, false); }

    private void change(String list, String item, boolean add) {
        synchronized (Store.class) {
            Set<String> all = new HashSet<>(saved.getStringSet(list, new HashSet<>()));
            if (add) all.add(item); else all.remove(item);
            saved.edit().putStringSet(list, all).commit();
        }
    }

    /** Which app handled SMS before this one, so that lifting the lock can hand it back. */
    String smsAppBefore() { return saved.getString("smsApp", ""); }
    void smsAppBefore(String name) { saved.edit().putString("smsApp", name).apply(); }

    /** After an emergency call the emergency services may ring back from any number. */
    long openLineUntil() { return saved.getLong("openLine", 0); }
    void openLineUntil(long time) { saved.edit().putLong("openLine", time).commit(); }
}
