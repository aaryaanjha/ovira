package com.ovirascience.work;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.telecom.TelecomManager;

/**
 * Android tells the phone app about missed calls here instead of showing its own notice, which would
 * contain the number. The app lists the client by name under "To do".
 */
public final class MissedCallReceiver extends BroadcastReceiver {
    @Override public void onReceive(Context context, Intent intent) {
        if (TelecomManager.ACTION_SHOW_MISSED_CALLS_NOTIFICATION.equals(intent.getAction())) CallHistory.clearAfterCall(context);
    }
}
