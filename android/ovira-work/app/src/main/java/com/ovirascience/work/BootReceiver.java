package com.ovirascience.work;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

public final class BootReceiver extends BroadcastReceiver {
    @Override public void onReceive(Context context, Intent intent) {
        App.prepare(context);
        ShiftService.update(context);
        // Some versions of Android show their own home screen after a restart although this app is set as the
        // home screen, and nothing is pinned until it opens. So a locked device opens it itself. Android lets
        // the device owner do that from the background.
        if (PhoneLock.isOwner(context) && new Store(context).locked())
            context.startActivity(new Intent(context, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
    }
}
