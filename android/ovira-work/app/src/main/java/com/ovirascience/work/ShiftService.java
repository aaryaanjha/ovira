package com.ovirascience.work;

import android.app.Notification;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.util.Log;

/** Runs during a shift, with a visible notice, so new clients are announced while the screen is off. */
public final class ShiftService extends Service {
    private static final long EVERY = 30000;
    private static boolean running;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private final Runnable round = new Runnable() {
        @Override public void run() {
            // While the app is open it asks for itself.
            if (!MainActivity.visible()) App.WORK.execute(() -> Sync.run(ShiftService.this));
            handler.postDelayed(this, EVERY);
        }
    };

    static void update(Context context) {
        boolean wanted = new Store(context).onShift();
        if (wanted == running) return;
        Intent service = new Intent(context, ShiftService.class);
        try { if (wanted) context.startForegroundService(service); else context.stopService(service); }
        catch (RuntimeException error) { Log.w("OviraWork", "Shift service could not start yet", error); }
    }

    @Override public void onCreate() {
        super.onCreate();
        running = true;
        PendingIntent open = PendingIntent.getActivity(this, 0, new Intent(this, MainActivity.class), PendingIntent.FLAG_IMMUTABLE);
        startForeground(App.NOTE_SHIFT, new Notification.Builder(this, App.CHANNEL_SHIFT).setSmallIcon(R.drawable.ic_notify)
            .setContentTitle("Shift is on").setContentText("Calls and messages with clients are recorded.").setContentIntent(open).setOngoing(true).build());
        handler.postDelayed(round, EVERY);
    }

    @Override public int onStartCommand(Intent intent, int flags, int id) { return START_STICKY; }
    @Override public void onDestroy() { running = false; handler.removeCallbacksAndMessages(null); super.onDestroy(); }
    @Override public IBinder onBind(Intent intent) { return null; }
}
