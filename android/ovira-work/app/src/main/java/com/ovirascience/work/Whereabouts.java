package com.ovirascience.work;

import android.Manifest;
import android.annotation.SuppressLint;
import android.content.Context;
import android.content.pm.PackageManager;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.os.Build;
import android.os.Bundle;
import android.os.Looper;
import android.util.Log;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Where the phone is, day and night. It runs only when the owner switched location on and this person
 * agreed on this phone, and a notice says so all the time. Unlike the microphone it does not need a shift.
 */
final class Whereabouts {
    static final long EVERY = 5 * 60 * 1000;
    private static final int AT_ONCE = 100;
    private static LocationListener listener;
    private static long lastAt;

    private Whereabouts() {}

    static boolean allowed(Context context) {
        return context.checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED;
    }
    /** Without this, location starts again only when the app is opened after a restart. */
    static boolean allowedAlways(Context context) {
        return context.checkSelfPermission(Manifest.permission.ACCESS_BACKGROUND_LOCATION) == PackageManager.PERMISSION_GRANTED;
    }

    static boolean wanted(Store store) { return store.locate() && !store.token().isEmpty(); }
    static boolean wanted(Context context) { return allowed(context) && wanted(new Store(context)); }

    /** Called by ShiftService, which shows the notice Android asks for. */
    @SuppressLint("MissingPermission") // wanted() checks it.
    static synchronized void start(Context context) {
        if (listener != null) return;
        Context app = context.getApplicationContext();
        LocationManager manager = app.getSystemService(LocationManager.class);
        if (manager == null) return;
        LocationListener next = new LocationListener() {
            @Override public void onLocationChanged(Location place) { found(app, place); }
            // Android 10 calls these three; without them it would crash there.
            @Override public void onStatusChanged(String provider, int status, Bundle extras) {}
            @Override public void onProviderEnabled(String provider) {}
            @Override public void onProviderDisabled(String provider) {}
        };
        boolean started = false;
        for (String provider : providers(manager)) {
            try { manager.requestLocationUpdates(provider, EVERY, 0, next, Looper.getMainLooper()); started = true; }
            catch (RuntimeException missing) { Log.w("OviraWork", "Location source not available: " + provider); }
        }
        if (started) listener = next;
    }

    static synchronized void stop(Context context) {
        if (listener == null) return;
        context.getApplicationContext().getSystemService(LocationManager.class).removeUpdates(listener);
        listener = null;
        lastAt = 0;
    }

    private static List<String> providers(LocationManager manager) {
        List<String> all = manager.getAllProviders(), use = new ArrayList<>();
        if (Build.VERSION.SDK_INT >= 31 && all.contains(LocationManager.FUSED_PROVIDER)) return Collections.singletonList(LocationManager.FUSED_PROVIDER);
        for (String provider : new String[] {LocationManager.GPS_PROVIDER, LocationManager.NETWORK_PROVIDER}) if (all.contains(provider)) use.add(provider);
        return use;
    }

    /** Two sources may report at the same time: one place every few minutes is enough. */
    static synchronized boolean isNew(long at) {
        if (at < lastAt + EVERY * 4 / 5) return false;
        lastAt = at;
        return true;
    }

    private static void found(Context context, Location place) {
        if (!wanted(context) || !isNew(place.getTime())) return;
        try {
            new Store(context).addPlace(new JSONObject().put("at", place.getTime()).put("lat", place.getLatitude()).put("lng", place.getLongitude())
                .put("accuracy", place.hasAccuracy() ? place.getAccuracy() : 0).toString());
        } catch (JSONException impossible) { return; }
        send(context);
    }

    /** Places wait here without internet and go out together. */
    static void send(Context context) {
        Context app = context.getApplicationContext();
        App.CALLS.execute(() -> {
            Store store = new Store(app);
            List<String> waiting = new ArrayList<>(store.places());
            if (waiting.isEmpty() || !wanted(store)) return;
            if (waiting.size() > AT_ONCE) waiting = waiting.subList(0, AT_ONCE);
            try {
                JSONArray points = new JSONArray();
                for (String place : waiting) points.put(new JSONObject(place));
                Api.Reply answer = new Api(app).post("location", new JSONObject().put("points", points));
                if (answer.ok() || answer.status == 400) store.removePlaces(waiting);
            } catch (JSONException broken) { store.removePlaces(waiting); }
        });
    }
}
