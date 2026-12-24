package com.ovirascience.work;

import android.app.Service;
import android.content.Intent;
import android.os.IBinder;

/** Android only accepts an SMS app that has this. Quick replies from the call screen are not used. */
public final class QuickReplyService extends Service {
    @Override public int onStartCommand(Intent intent, int flags, int id) { stopSelf(id); return START_NOT_STICKY; }
    @Override public IBinder onBind(Intent intent) { return null; }
}
