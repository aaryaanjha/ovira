package com.ovirascience.work;

import android.app.Notification;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.util.Log;

/** Runs during a shift or a recording, and day and night while location is on, with a visible notice that says which, so new clients are announced while the screen is off. */
public final class ShiftService extends Service {
    private static final long EVERY = 30000;
    private static final String LOCATION = "+location";
    /** What the notice says now. Empty while the service is off. */
    private static volatile String shown = "";
    /** Outside a shift the phone asks the server less often, to save the battery. */
    private static final int RESTING = 10;
    private int rounds;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private final Runnable round = new Runnable() {
        @Override public void run() {
            // While the app is open it asks for itself.
            if (!MainActivity.visible() && (new Store(ShiftService.this).onShift() || ++rounds % RESTING == 0)) App.WORK.execute(() -> Sync.run(ShiftService.this));
            handler.postDelayed(this, EVERY);
        }
    };

    static String wanted(Context context) {
        Store store = new Store(context);
        return (Recorder.recording() ? "recording" : !store.onShift() ? "" : store.agreed() && store.recordShift() && store.paused() ? "paused" : "shift") + (Whereabouts.wanted(context) ? LOCATION : "");
    }

    static synchronized void update(Context context) {
        String wanted = wanted(context);
        if (wanted.equals(shown)) return;
        Intent service = new Intent(context, ShiftService.class);
        try { if (!wanted.isEmpty()) context.startForegroundService(service); else context.stopService(service); }
        catch (RuntimeException error) { Log.w("OviraWork", "Shift service could not start yet", error); }
    }

    @Override public void onCreate() { super.onCreate(); handler.postDelayed(round, EVERY); }

    @Override public int onStartCommand(Intent intent, int flags, int id) {
        String now = wanted(this);
        boolean recording = now.startsWith("recording"), paused = now.startsWith("paused"), location = now.endsWith(LOCATION), resting = now.equals(LOCATION);
        PendingIntent open = PendingIntent.getActivity(this, 0, new Intent(this, MainActivity.class), PendingIntent.FLAG_IMMUTABLE);
        Notification notice = new Notification.Builder(this, App.CHANNEL_SHIFT).setSmallIcon(R.drawable.ic_notify)
            .setContentTitle(recording ? "Recording: the microphone is on" : paused ? "Shift is on. Recording is paused" : resting ? "Location is on" : "Shift is on")
            .setContentText((recording ? "Open the app to pause it." : resting ? "Your shift is off and the microphone is off." : "New clients are announced here.") + (location && !resting ? " Location is on." : "")).setContentIntent(open).setOngoing(true).build();
        int data = ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC, place = location ? ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION : 0;
        int microphone = recording && Build.VERSION.SDK_INT >= 30 ? ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE : 0;
        // Android gives the microphone and location only to an app that was opened. Without them the shift itself
        // goes on, and location is tried again with the next check.
        if (!show(notice, data | place | microphone) && !show(notice, data | place)) {
            show(notice, data);
            now = now.replace(LOCATION, "");
        }
        if (now.endsWith(LOCATION)) Whereabouts.start(this); else Whereabouts.stop(this);
        shown = now;
        if (now.isEmpty()) stopSelf();
        return START_STICKY;
    }
    private boolean show(Notification notice, int type) {
        try { startForeground(App.NOTE_SHIFT, notice, type); return true; } catch (SecurityException closed) { return false; }
    }
    @Override public void onDestroy() { shown = ""; Whereabouts.stop(this); handler.removeCallbacksAndMessages(null); super.onDestroy(); }
    @Override public IBinder onBind(Intent intent) { return null; }
}
