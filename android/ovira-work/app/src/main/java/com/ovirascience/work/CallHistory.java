package com.ovirascience.work;

import android.Manifest;
import android.content.Context;
import android.content.pm.PackageManager;
import android.os.Handler;
import android.os.Looper;
import android.provider.CallLog;
import android.util.Log;

/** Keeps the phone's own call history empty. The Ovira server has the real record of every client call. */
final class CallHistory {
    private CallHistory() {}

    static void clear(Context context) {
        if (new Store(context).givenBack()) return; // A device that was given back keeps its own history.
        if (context.checkSelfPermission(Manifest.permission.WRITE_CALL_LOG) != PackageManager.PERMISSION_GRANTED) return;
        try { context.getContentResolver().delete(CallLog.Calls.CONTENT_URI, CallLog.Calls.DATE + " >= ?", new String[] {String.valueOf(Place.historyFrom(context))}); }
        catch (RuntimeException error) { Log.w("OviraWork", "Call history could not be cleared", error); }
    }

    /** Android writes the entry a moment after a call ends, so clear it a few times. */
    static void clearAfterCall(Context context) {
        Context app = context.getApplicationContext();
        Handler handler = new Handler(Looper.getMainLooper());
        for (long delay : new long[] {500, 2000, 6000, 20000}) handler.postDelayed(() -> App.WORK.execute(() -> clear(app)), delay);
    }
}
