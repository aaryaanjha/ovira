package com.ovirascience.work;

import android.app.Activity;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** Android reports here whether a part of an SMS left the phone. */
public final class SmsSentReceiver extends BroadcastReceiver {
    @Override public void onReceive(Context context, Intent intent) {
        String id = intent.getStringExtra("id");
        if (id != null) Texts.partSent(context.getApplicationContext(), id, getResultCode() == Activity.RESULT_OK);
    }
}
