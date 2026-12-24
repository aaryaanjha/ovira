package com.ovirascience.work;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** Android only accepts an SMS app that takes picture messages too. They are not supported, so nothing happens. */
public final class MmsReceiver extends BroadcastReceiver {
    @Override public void onReceive(Context context, Intent intent) {}
}
