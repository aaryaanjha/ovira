package com.ovirascience.work;

import android.app.Activity;
import android.content.Context;

/** What differs between the real app and the test build, which has its own version of this file (app/src/testing). */
final class Place {
    private Place() {}

    static String server(Context context) { return context.getString(R.string.server); }
    /** What the server is told about the lock. */
    static String lock(Context context, String real) { return real; }
    /** Calls in the phone's own history from this moment on are cleared. */
    static long historyFrom(Context context) { return 0; }
    /** Anything else to ask before the first use. True when a system window was opened for it. */
    static boolean asks(Activity activity, int request) { return false; }
    static void check(Activity activity, Runnable ready) {}
}
