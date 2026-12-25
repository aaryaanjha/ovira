package com.ovirascience.work;

import android.app.Activity;
import android.app.Application;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.Gravity;
import android.view.PixelCopy;
import android.view.View;
import android.view.ViewGroup;
import android.widget.FrameLayout;
import android.widget.TextView;
import java.io.ByteArrayOutputStream;

/**
 * The owner looking at the screen of a locked company device during a shift. Only this app's own window
 * is copied (on a locked device there is nothing else to see), a small picture every few seconds, and
 * a red bar says so the whole time. The server keeps only the latest picture and decides when this is
 * allowed: owner switch on, shift running, device fully locked, rules accepted.
 */
final class ScreenShare {
    private static final long EVERY = 2000;
    private static final int WIDTH = 720;
    private static final Handler MAIN = new Handler(Looper.getMainLooper());
    private static final String BAR = "ovira-viewing";
    private static volatile boolean wanted;
    private static boolean running, sending;
    private static Activity front;

    private ScreenShare() {}

    static void attach(Application app) {
        app.registerActivityLifecycleCallbacks(new Application.ActivityLifecycleCallbacks() {
            @Override public void onActivityResumed(Activity activity) { front = activity; mark(); }
            @Override public void onActivityPaused(Activity activity) { if (front == activity) front = null; }
            @Override public void onActivityCreated(Activity activity, Bundle state) {}
            @Override public void onActivityStarted(Activity activity) {}
            @Override public void onActivityStopped(Activity activity) {}
            @Override public void onActivitySaveInstanceState(Activity activity, Bundle state) {}
            @Override public void onActivityDestroyed(Activity activity) {}
        });
    }

    static boolean wanted() { return wanted; }

    /** Called with every answer from the server. */
    static void set(boolean on) {
        wanted = on;
        MAIN.post(() -> {
            mark();
            if (wanted && !running) { running = true; MAIN.post(ScreenShare::next); }
        });
    }

    private static void mark() {
        if (front == null) return;
        ViewGroup window = (ViewGroup) front.getWindow().getDecorView();
        View bar = window.findViewWithTag(BAR);
        if (wanted && bar == null) {
            TextView text = new TextView(front);
            text.setTag(BAR);
            text.setText("●  Ovira is viewing this screen");
            text.setTextColor(Color.WHITE);
            text.setBackgroundColor(Color.parseColor("#b3402e"));
            text.setGravity(Gravity.CENTER);
            text.setPadding(24, 10, 24, 10);
            window.addView(text, new FrameLayout.LayoutParams(FrameLayout.LayoutParams.WRAP_CONTENT, FrameLayout.LayoutParams.WRAP_CONTENT, Gravity.BOTTOM | Gravity.CENTER_HORIZONTAL));
        } else if (!wanted && bar != null) window.removeView(bar);
    }

    private static void next() {
        if (!wanted) { running = false; return; }
        MAIN.postDelayed(ScreenShare::next, EVERY);
        Activity activity = front;
        View view = activity == null ? null : activity.getWindow().getDecorView();
        if (view == null || view.getWidth() == 0 || sending) return;
        int width = Math.min(WIDTH, view.getWidth());
        Bitmap picture = Bitmap.createBitmap(width, Math.max(1, view.getHeight() * width / view.getWidth()), Bitmap.Config.ARGB_8888);
        try {
            PixelCopy.request(activity.getWindow(), picture, result -> {
                if (result != PixelCopy.SUCCESS) return;
                sending = true;
                App.FILES.execute(() -> {
                    try { send(activity.getApplicationContext(), picture); } finally { MAIN.post(() -> sending = false); }
                });
            }, MAIN);
        } catch (IllegalArgumentException notReady) { /* The window has no surface yet. */ }
    }

    private static void send(android.content.Context context, Bitmap picture) {
        ByteArrayOutputStream jpeg = new ByteArrayOutputStream();
        picture.compress(Bitmap.CompressFormat.JPEG, 55, jpeg);
        Api.Reply answer = new Api(context).upload("screen", jpeg.toByteArray());
        if (answer.status == 400 || answer.status == 403) wanted = false; // The server says stop.
        if (answer.ok() && !answer.data().optBoolean("more")) wanted = false;
        if (!wanted) MAIN.post(ScreenShare::mark);
    }
}
