package com.ovirascience.work;

import android.app.Notification;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Intent;
import android.telecom.Call;
import android.telecom.CallAudioState;
import android.telecom.InCallService;

/**
 * The phone app's side of a call on this phone's own SIM. DirectCalls knows who the other side is.
 * No screen shows a number.
 */
public final class PhoneService extends InCallService {
    private static final long OPEN_LINE = 60 * 60 * 1000;
    static PhoneService running;
    static Call current;

    private final Call.Callback changes = new Call.Callback() {
        @Override public void onStateChanged(Call call, int state) {
            if (state == Call.STATE_ACTIVE) {
                getSystemService(NotificationManager.class).cancel(App.NOTE_CALL);
                if (DirectCalls.current != null) DirectCalls.current.connected = true;
                Recorder.update(PhoneService.this);
            }
            CallActivity.refresh();
        }
    };

    @Override public void onCreate() { super.onCreate(); running = this; }
    @Override public void onDestroy() { running = null; current = null; super.onDestroy(); }

    @Override public void onCallAdded(Call call) {
        Store store = new Store(this);
        boolean incoming = call.getDetails().getCallDirection() == Call.Details.DIRECTION_INCOMING;
        String number = ScreeningService.number(call.getDetails());
        boolean emergency = !incoming && Numbers.isEmergency(number);
        if (incoming ? !ScreeningService.mayRing(store) : !emergency && !DirectCalls.expects(number)) {
            if (incoming) call.reject(false, null); else call.disconnect();
            return;
        }
        if (current != null && incoming && store.sim()) DirectCalls.missed(getApplicationContext(), number);
        if (current != null) { call.reject(false, null); return; } // One call at a time.
        current = call;
        call.registerCallback(changes);
        if (emergency) {
            store.openLineUntil(System.currentTimeMillis() + OPEN_LINE);
            DirectCalls.current = null; // Never mix this up with a client call that did not get through.
        }
        if (incoming && store.sim()) DirectCalls.ringing(getApplicationContext(), number);
        Recorder.update(this);
        show(emergency);
    }

    @Override public void onCallRemoved(Call call) {
        CallHistory.clearAfterCall(this);
        if (call != current) return;
        call.unregisterCallback(changes);
        current = null;
        DirectCalls.ended(getApplicationContext(), call.getDetails().getConnectTimeMillis(), call.getDetails().getDisconnectCause());
        getSystemService(NotificationManager.class).cancel(App.NOTE_CALL);
        Recorder.update(this);
        CallActivity.refresh();
        MainActivity.callEnded();
    }

    @Override public void onCallAudioStateChanged(CallAudioState state) { CallActivity.refresh(); }

    private void show(boolean emergency) {
        Intent screen = new Intent(this, CallActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        PendingIntent open = PendingIntent.getActivity(this, 0, screen, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        // With the screen off Android opens the call screen through this notification.
        getSystemService(NotificationManager.class).notify(App.NOTE_CALL, new Notification.Builder(this, App.CHANNEL_CALLS)
            .setSmallIcon(R.drawable.ic_notify).setContentTitle(emergency ? "Emergency call" : "Client call").setContentText("Tap to open")
            .setCategory(Notification.CATEGORY_CALL).setOngoing(true).setContentIntent(open).setFullScreenIntent(open, true).build());
        startActivity(screen);
    }
}
