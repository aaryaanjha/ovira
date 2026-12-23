package com.ovirascience.work;

import android.app.Application;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public final class App extends Application {
    static final String CHANNEL_CALLS = "calls", CHANNEL_CLIENTS = "clients", CHANNEL_SHIFT = "shift";
    static final int NOTE_CALL = 1, NOTE_SHIFT = 2, NOTE_CLIENT = 3;
    /** Server requests, away from the screen's own thread. */
    static final ExecutorService WORK = Executors.newFixedThreadPool(3);

    @Override public void onCreate() {
        super.onCreate();
        NotificationManager manager = getSystemService(NotificationManager.class);
        NotificationChannel calls = new NotificationChannel(CHANNEL_CALLS, "Calls", NotificationManager.IMPORTANCE_HIGH);
        calls.setSound(null, null); // Android itself plays the ringtone.
        manager.createNotificationChannel(calls);
        manager.createNotificationChannel(new NotificationChannel(CHANNEL_CLIENTS, "New clients", NotificationManager.IMPORTANCE_HIGH));
        manager.createNotificationChannel(new NotificationChannel(CHANNEL_SHIFT, "Shift", NotificationManager.IMPORTANCE_LOW));
        PhoneLock.apply(this);
        CallHistory.clear(this);
    }
}
