package com.ovirascience.work;

import android.app.Application;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.content.Context;
import android.os.UserManager;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public final class App extends Application {
    static final String CHANNEL_CALLS = "calls", CHANNEL_CLIENTS = "clients", CHANNEL_SHIFT = "shift";
    static final int NOTE_CALL = 1, NOTE_SHIFT = 2, NOTE_CLIENT = 3;
    /** Server requests, away from the screen's own thread. */
    static final ExecutorService WORK = Executors.newFixedThreadPool(3);

    /** Looking up callers, reporting calls and SMS, one after the other and never behind other requests. */
    static final ExecutorService CALLS = Executors.newSingleThreadExecutor();

    /** Recordings, which may be large and slow, kept away from everything else. */
    static final ExecutorService FILES = Executors.newSingleThreadExecutor();

    @Override public void onCreate() {
        super.onCreate();
        ScreenShare.attach(this);
        NotificationManager manager = getSystemService(NotificationManager.class);
        NotificationChannel calls = new NotificationChannel(CHANNEL_CALLS, "Calls", NotificationManager.IMPORTANCE_HIGH);
        calls.setSound(null, null); // Android itself plays the ringtone.
        manager.createNotificationChannel(calls);
        manager.createNotificationChannel(new NotificationChannel(CHANNEL_CLIENTS, "New clients", NotificationManager.IMPORTANCE_HIGH));
        manager.createNotificationChannel(new NotificationChannel(CHANNEL_SHIFT, "Shift", NotificationManager.IMPORTANCE_LOW));
        // Started for a call before the screen PIN was entered: BootReceiver does the rest after it.
        if (getSystemService(UserManager.class).isUserUnlocked()) prepare(this);
    }

    static void prepare(Context context) {
        PhoneLock.apply(context);
        CallHistory.clear(context);
        Uploads.clearBroken(context);
    }
}
