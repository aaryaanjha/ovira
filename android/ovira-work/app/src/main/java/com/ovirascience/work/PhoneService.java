package com.ovirascience.work;

import android.app.Notification;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Intent;
import android.telecom.Call;
import android.telecom.CallAudioState;
import android.telecom.InCallService;
import android.telecom.VideoProfile;

/**
 * The phone app's side of a call. Client calls always arrive from an Ovira number: the person presses
 * Call, the server rings this phone and then connects the client. So the client's number is never here.
 */
public final class PhoneService extends InCallService {
    private static final long OPEN_LINE = 60 * 60 * 1000;
    static PhoneService running;
    static Call current;

    private final Call.Callback changes = new Call.Callback() {
        @Override public void onStateChanged(Call call, int state) {
            if (state == Call.STATE_ACTIVE) getSystemService(NotificationManager.class).cancel(App.NOTE_CALL);
            CallActivity.refresh();
        }
    };

    @Override public void onCreate() { super.onCreate(); running = this; }
    @Override public void onDestroy() { running = null; current = null; super.onDestroy(); }

    @Override public void onCallAdded(Call call) {
        Store store = new Store(this);
        boolean incoming = call.getDetails().getCallDirection() == Call.Details.DIRECTION_INCOMING;
        if (incoming ? !ScreeningService.mayRing(store, call.getDetails()) : !Numbers.isEmergency(ScreeningService.number(call.getDetails()))) {
            if (incoming) call.reject(false, null); else call.disconnect();
            return;
        }
        if (current != null) { call.reject(false, null); return; } // One call at a time.
        current = call;
        call.registerCallback(changes);
        if (!incoming) store.openLineUntil(System.currentTimeMillis() + OPEN_LINE);
        if (incoming && System.currentTimeMillis() < store.expectCallUntil()) {
            store.expectCallUntil(0);
            call.answer(VideoProfile.STATE_AUDIO_ONLY); // The person just pressed Call and is waiting for this.
        }
        show(incoming);
    }

    @Override public void onCallRemoved(Call call) {
        CallHistory.clearAfterCall(this);
        if (call != current) return;
        call.unregisterCallback(changes);
        current = null;
        getSystemService(NotificationManager.class).cancel(App.NOTE_CALL);
        CallActivity.refresh();
        MainActivity.callEnded();
    }

    @Override public void onCallAudioStateChanged(CallAudioState state) { CallActivity.refresh(); }

    private void show(boolean incoming) {
        Intent screen = new Intent(this, CallActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        PendingIntent open = PendingIntent.getActivity(this, 0, screen, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        // With the screen off Android opens the call screen through this notification.
        getSystemService(NotificationManager.class).notify(App.NOTE_CALL, new Notification.Builder(this, App.CHANNEL_CALLS)
            .setSmallIcon(R.drawable.ic_notify).setContentTitle(incoming ? "Ovira call" : "Emergency call").setContentText("Tap to open")
            .setCategory(Notification.CATEGORY_CALL).setOngoing(true).setContentIntent(open).setFullScreenIntent(open, true).build());
        startActivity(screen);
    }
}
