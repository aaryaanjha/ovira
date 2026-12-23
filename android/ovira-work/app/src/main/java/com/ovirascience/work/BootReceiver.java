package com.ovirascience.work;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

public final class BootReceiver extends BroadcastReceiver {
    @Override public void onReceive(Context context, Intent intent) {
        PhoneLock.apply(context);
        ShiftService.update(context);
    }
}
