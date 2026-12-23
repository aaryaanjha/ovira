package com.ovirascience.work;

import android.app.admin.DeviceAdminReceiver;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;

/** Makes the app the phone's device owner once the phone is set up as company-owned. */
public final class AdminReceiver extends DeviceAdminReceiver {
    static ComponentName name(Context context) { return new ComponentName(context, AdminReceiver.class); }

    @Override public void onEnabled(Context context, Intent intent) { PhoneLock.apply(context); }

    @Override public void onProfileProvisioningComplete(Context context, Intent intent) {
        PhoneLock.apply(context);
        context.startActivity(new Intent(context, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
    }
}
