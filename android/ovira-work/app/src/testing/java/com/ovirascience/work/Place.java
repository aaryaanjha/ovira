package com.ovirascience.work;

import android.Manifest;
import android.app.Activity;
import android.app.AlertDialog;
import android.app.role.RoleManager;
import android.content.Context;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.text.InputType;
import android.widget.EditText;
import java.net.HttpURLConnection;
import java.net.URL;

/**
 * The test build. It talks to the test copy of the site on a computer, over USB (localhost) or the
 * same Wi-Fi, and lets calls and SMS be tried on a device that is not locked. Never for staff.
 */
final class Place {
    private static final String CABLE = "http://localhost:3000";
    private static boolean askedSms;

    private Place() {}

    private static SharedPreferences saved(Context context) { return context.getApplicationContext().createDeviceProtectedStorageContext().getSharedPreferences("testing", Context.MODE_PRIVATE); }
    static String server(Context context) { return saved(context).getString("server", CABLE); }

    /** The server allows the SIM only on a locked phone. Here it is enough to be the phone app. */
    static String lock(Context context, String real) {
        return PhoneLock.canCall(context) && PhoneLock.isPhoneApp(context) && context.checkSelfPermission(Manifest.permission.CALL_PHONE) == PackageManager.PERMISSION_GRANTED ? "full" : real;
    }

    /** The tester's own older calls stay. */
    static long historyFrom(Context context) {
        try { return context.getPackageManager().getPackageInfo(context.getPackageName(), 0).firstInstallTime; }
        catch (PackageManager.NameNotFoundException impossible) { return System.currentTimeMillis(); }
    }

    static boolean asks(Activity activity, int request) {
        RoleManager roles = activity.getSystemService(RoleManager.class);
        if (askedSms || !hasSms(activity) || PhoneLock.isOwner(activity) || !roles.isRoleAvailable(RoleManager.ROLE_SMS) || roles.isRoleHeld(RoleManager.ROLE_SMS)) return false;
        askedSms = true;
        activity.startActivityForResult(roles.createRequestRoleIntent(RoleManager.ROLE_SMS), request);
        return true;
    }

    /** The calls-only test build (TEST_BUILD=calls) is made without SMS. */
    private static boolean hasSms(Context context) {
        try {
            String[] asked = context.getPackageManager().getPackageInfo(context.getPackageName(), PackageManager.GET_PERMISSIONS).requestedPermissions;
            return asked != null && java.util.Arrays.asList(asked).contains(Manifest.permission.RECEIVE_SMS);
        } catch (PackageManager.NameNotFoundException impossible) { return false; }
    }

    /** Asks for the computer's address when the test copy cannot be reached. */
    static void check(Activity activity, Runnable ready) {
        App.WORK.execute(() -> {
            boolean found = answers(server(activity));
            activity.runOnUiThread(() -> { if (found) ready.run(); else if (!activity.isFinishing()) ask(activity, ready); });
        });
    }

    private static boolean answers(String server) {
        try {
            HttpURLConnection connection = (HttpURLConnection) new URL(server + "/robots.txt").openConnection();
            connection.setConnectTimeout(4000);
            connection.setReadTimeout(8000);
            try { return connection.getResponseCode() == 200; } finally { connection.disconnect(); }
        } catch (java.io.IOException | RuntimeException error) { return false; }
    }

    /** "192.168.1.5" or "http://192.168.1.5:3000/" both become the full address. */
    static String address(String typed) {
        String text = typed.trim().replaceFirst("(?i)^https?://", "").replaceFirst("/.*$", "");
        return text.isEmpty() ? CABLE : "http://" + (text.contains(":") ? text : text + ":3000");
    }

    private static void ask(Activity activity, Runnable ready) {
        EditText field = new EditText(activity);
        field.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
        field.setHint("192.168.1.5:3000");
        String now = server(activity);
        if (!now.equals(CABLE)) field.setText(now.replaceFirst("^http://", ""));
        new AlertDialog.Builder(activity).setTitle("Test version: address of the computer")
            .setMessage("The test copy could not be reached. Use the same Wi-Fi as the computer and enter its address.")
            .setView(field).setCancelable(false)
            .setPositiveButton("Connect", (dialog, button) -> {
                saved(activity).edit().putString("server", address(field.getText().toString())).commit();
                check(activity, ready);
            }).show();
    }
}
