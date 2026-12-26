package com.ovirascience.work;

import android.Manifest;
import android.app.Activity;
import android.app.ActivityManager;
import android.app.AlarmManager;
import android.app.PendingIntent;
import android.app.admin.DevicePolicyManager;
import android.app.admin.SystemUpdatePolicy;
import android.app.role.RoleManager;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.os.UserManager;
import android.provider.Settings;
import android.provider.Telephony;
import android.telecom.TelecomManager;
import android.util.Log;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;

/**
 * The lock. On a phone set up as company-owned this app is the device owner: it is the only app that
 * opens, it cannot be removed, and settings, other apps, USB and resets are switched off. The
 * owner can lift it from the panel at any time (Unlock, or Give back for good).
 *
 * With another management service in charge (an MDM), the app still pins itself to the screen when
 * that service allows it.
 */
final class PhoneLock {
    static final String[] RESTRICTIONS = {
        UserManager.DISALLOW_INSTALL_APPS,
        UserManager.DISALLOW_INSTALL_UNKNOWN_SOURCES,
        UserManager.DISALLOW_UNINSTALL_APPS,
        UserManager.DISALLOW_APPS_CONTROL,
        UserManager.DISALLOW_ADD_USER,
        UserManager.DISALLOW_MODIFY_ACCOUNTS,
        UserManager.DISALLOW_FACTORY_RESET,
        UserManager.DISALLOW_SAFE_BOOT,
        UserManager.DISALLOW_USB_FILE_TRANSFER,
        UserManager.DISALLOW_MOUNT_PHYSICAL_MEDIA,
        UserManager.DISALLOW_DEBUGGING_FEATURES,
        UserManager.DISALLOW_CONFIG_TETHERING,
        UserManager.DISALLOW_CONFIG_VPN,
        UserManager.DISALLOW_CONFIG_DATE_TIME,
        UserManager.DISALLOW_CONFIG_DEFAULT_APPS,
        UserManager.DISALLOW_BLUETOOTH_SHARING,
        UserManager.DISALLOW_BLUETOOTH,
        UserManager.DISALLOW_CONFIG_BLUETOOTH,
        UserManager.DISALLOW_OUTGOING_BEAM,
        UserManager.DISALLOW_CREATE_WINDOWS,
        // Staff cannot go offline or hide where the device is.
        UserManager.DISALLOW_AIRPLANE_MODE,
        UserManager.DISALLOW_CONFIG_MOBILE_NETWORKS,
        UserManager.DISALLOW_CONFIG_LOCATION,
    };
    private static final String[] CALLS = {
        Manifest.permission.CALL_PHONE, Manifest.permission.READ_PHONE_STATE,
        Manifest.permission.READ_CALL_LOG, Manifest.permission.WRITE_CALL_LOG,
    };
    private static final String[] SMS = {Manifest.permission.SEND_SMS, Manifest.permission.RECEIVE_SMS, Manifest.permission.READ_SMS};

    private PhoneLock() {}

    static DevicePolicyManager policy(Context context) { return context.getSystemService(DevicePolicyManager.class); }
    static boolean isOwner(Context context) { return policy(context).isDeviceOwnerApp(context.getPackageName()); }
    static boolean isPhoneApp(Context context) { return context.getSystemService(RoleManager.class).isRoleHeld(RoleManager.ROLE_DIALER); }

    /** False on a tablet that cannot make calls. Client calls then ring the person's work phone. */
    static boolean canCall(Context context) { return context.getSystemService(RoleManager.class).isRoleAvailable(RoleManager.ROLE_DIALER); }
    static boolean isSetUp(Context context) { return !canCall(context) || isPhoneApp(context); }

    /** SMS permissions belong to the phone's SMS app, which this one can only become on a company-owned phone. */
    static String[] permissions() { return CALLS; }
    /** Asked for only after the person agreed to recording. */
    static String[] recordingPermissions() {
        return new String[] {Manifest.permission.RECORD_AUDIO, Build.VERSION.SDK_INT >= 33 ? Manifest.permission.READ_MEDIA_AUDIO : Manifest.permission.READ_EXTERNAL_STORAGE};
    }
    static void allowRecording(Context context) { if (isOwner(context)) grant(context, recordingPermissions()); }
    /** After the person agreed. On a locked phone nobody can open Android's settings to turn location on. */
    static void allowLocation(Context context) {
        if (!isOwner(context)) return;
        grant(context, new String[] {Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION, Manifest.permission.ACCESS_BACKGROUND_LOCATION});
        if (Build.VERSION.SDK_INT >= 30) step("location", () -> policy(context).setLocationEnabled(AdminReceiver.name(context), true));
    }
    private static void grant(Context context, String[] permissions) {
        for (String permission : permissions) step(permission, () -> policy(context).setPermissionGrantState(
            AdminReceiver.name(context), context.getPackageName(), permission, DevicePolicyManager.PERMISSION_GRANT_STATE_GRANTED));
    }

    /** Client messages arrive here and nowhere else. The app from before gets its place back when the lock is lifted. */
    private static void smsApp(Context context, boolean ours) {
        Store store = new Store(context);
        String now = Telephony.Sms.getDefaultSmsPackage(context), self = context.getPackageName();
        if (now == null && ours && !canCall(context) || ours == self.equals(now)) return;
        if (ours && now != null) store.smsAppBefore(now);
        String next = ours ? self : store.smsAppBefore();
        if (!next.isEmpty()) policy(context).setDefaultSmsApplication(AdminReceiver.name(context), next);
    }

    static final String HOME = ".Home", CALLS_APP = ".Calls";

    static ComponentName alias(Context context, String name) {
        return new ComponentName(context.getPackageName(), context.getPackageName() + name);
    }

    /**
     * Whether this app can be chosen as the home screen and the phone and SMS app. Withdrawn when the device is
     * given back: Android then returns to its own apps instead of staying with this one until it is uninstalled.
     */
    private static void offer(Context context, boolean yes) {
        for (String name : new String[] {HOME, CALLS_APP}) step("offer " + name, () -> context.getPackageManager().setComponentEnabledSetting(
            alias(context, name), yes ? PackageManager.COMPONENT_ENABLED_STATE_DEFAULT : PackageManager.COMPONENT_ENABLED_STATE_DISABLED,
            PackageManager.DONT_KILL_APP));
    }

    /** What the panel shows: "full", "kiosk" or "off". */
    static String state(Context context) {
        boolean pinned = context.getSystemService(ActivityManager.class).getLockTaskModeState() == ActivityManager.LOCK_TASK_MODE_LOCKED;
        return Place.lock(context, !pinned ? "off" : isOwner(context) ? "full" : "kiosk");
    }

    /** Follows the owner's decision from the panel. */
    static void follow(Context context, boolean locked, boolean released) {
        Store store = new Store(context);
        if (released && isOwner(context)) {
            store.locked(false);
            store.givenBack(true);
            if (!store.releasing()) store.releasing(true);
            release(context);
        } else if (store.locked() != locked || store.releasing()) {
            // The owner can change their mind until ownership is dropped.
            store.releasing(false);
            store.locked(locked);
            apply(context);
        }
        MainActivity.refreshLock();
    }

    static void apply(Context context) {
        if (!isOwner(context)) return;
        Store store = new Store(context);
        if (store.releasing()) release(context);
        else if (store.locked()) close(context);
        else open(context);
    }

    /**
     * How long the lifted lock is left to reach the device's storage before ownership is dropped. Android saves
     * both a moment later, not at once: if the power went off in between, the restrictions could come back with
     * no owner left to lift them, and the device would stay half locked for good.
     */
    static final long RELEASE_WAIT = 60_000;

    /** Gives the device back in two steps: lift everything, and only later, if nothing is left, let go. */
    private static void release(Context context) {
        Store store = new Store(context);
        if (!isOwner(context) || !store.releasing()) return;
        int boot = Settings.Global.getInt(context.getContentResolver(), Settings.Global.BOOT_COUNT, 0);
        // A restart or a lost process does not end this: the time is saved, and after a restart it starts again.
        long now = SystemClock.elapsedRealtime(), since = store.releaseAt(boot);
        if (since != 0 && now - since < RELEASE_WAIT) return;
        // What is in force, not what this app remembers asking for: letting go with one still on keeps it for good.
        boolean clear = Arrays.stream(RESTRICTIONS).noneMatch(restriction -> inForce(context, restriction));
        if (since == 0 || !clear) {
            open(context);
            offer(context, false);
            store.releaseAt(boot, now);
            comeBack(context.getApplicationContext());
            return;
        }
        // From here on the phone is an ordinary phone again. Undoing this needs a new setup.
        policy(context).clearDeviceOwnerApp(context.getPackageName());
        store.releasing(false);
    }

    /** Finishes the release after the wait, also if the app is no longer open by then. */
    private static void comeBack(Context app) {
        new Handler(Looper.getMainLooper()).postDelayed(() -> release(app), RELEASE_WAIT);
        step("come back", () -> app.getSystemService(AlarmManager.class).setAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME_WAKEUP,
            SystemClock.elapsedRealtime() + RELEASE_WAIT + 5_000,
            PendingIntent.getBroadcast(app, 0, new Intent(app, BootReceiver.class), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT)));
    }

    private static void close(Context context) {
        DevicePolicyManager policy = policy(context);
        ComponentName admin = AdminReceiver.name(context);
        // Each step on its own: a phone maker that lacks one must not lose the rest.
        offer(context, true);
        new Store(context).givenBack(false);
        grant(context, CALLS);
        step("SMS app", () -> smsApp(context, true));
        grant(context, SMS);
        // Android lists nearby Wi-Fi only to apps allowed to use location. This shares nothing: places are
        // recorded and sent only after the owner switched location on and the person agreed (Whereabouts).
        grant(context, new String[] {Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION});
        if (Build.VERSION.SDK_INT >= 33) step("notifications", () -> policy.setPermissionGrantState(admin, context.getPackageName(),
            Manifest.permission.POST_NOTIFICATIONS, DevicePolicyManager.PERMISSION_GRANT_STATE_GRANTED));
        if (Build.VERSION.SDK_INT >= 34 && !isSetUp(context)) step("phone app", () -> policy.setDefaultDialerApplication(context.getPackageName()));
        step("lock packages", () -> policy.setLockTaskPackages(admin, lockPackages(context)));
        // The clock and battery, the lock screen, and the power menu (restart and emergency) stay.
        step("lock features", () -> policy.setLockTaskFeatures(admin, DevicePolicyManager.LOCK_TASK_FEATURE_SYSTEM_INFO
            | DevicePolicyManager.LOCK_TASK_FEATURE_KEYGUARD | DevicePolicyManager.LOCK_TASK_FEATURE_GLOBAL_ACTIONS));
        for (String restriction : RESTRICTIONS) if (!keptOpen(context, restriction)) step(restriction, () -> policy.addUserRestriction(admin, restriction));
        IntentFilter home = new IntentFilter(Intent.ACTION_MAIN);
        home.addCategory(Intent.CATEGORY_HOME);
        home.addCategory(Intent.CATEGORY_DEFAULT);
        step("home", () -> {
            policy.clearPackagePersistentPreferredActivities(admin, context.getPackageName());
            policy.addPersistentPreferredActivity(admin, home, alias(context, HOME));
        });
        step("status bar", () -> policy.setStatusBarDisabled(admin, true));
        step("camera", () -> policy.setCameraDisabled(admin, true));
        step("keep app", () -> policy.setUninstallBlocked(admin, context.getPackageName(), true));
        if (Build.VERSION.SDK_INT >= 30) step("keep running", () -> {
            List<String> self = new ArrayList<>();
            self.add(context.getPackageName());
            policy.setUserControlDisabledPackages(admin, self);
        });
        if (Build.VERSION.SDK_INT >= 30) step("location on", () -> policy.setLocationEnabled(admin, true));
        // Android updates install at night instead of interrupting a shift.
        step("updates", () -> policy.setSystemUpdatePolicy(admin, SystemUpdatePolicy.createWindowedInstallPolicy(60, 300)));
    }

    /** The test build (TEST_BUILD=1 in build-apk.sh) has to stay reachable from the computer, so its lock can always be removed. */
    private static boolean keptOpen(Context context, String restriction) {
        return (context.getApplicationInfo().flags & ApplicationInfo.FLAG_TEST_ONLY) != 0
            && (restriction.equals(UserManager.DISALLOW_DEBUGGING_FEATURES) || restriction.equals(UserManager.DISALLOW_FACTORY_RESET));
    }

    /**
     * Android keeps two records of a restriction: what this app asked for, and what is in force. If the power
     * goes off just after lifting one, they can differ afterwards: our record says it is gone, so clearing it
     * again does nothing, while it is still in force. Asking for it once more and clearing it puts them in step.
     */
    private static void lift(Context context, String restriction) {
        DevicePolicyManager policy = policy(context);
        ComponentName admin = AdminReceiver.name(context);
        policy.clearUserRestriction(admin, restriction);
        if (!inForce(context, restriction)) return;
        policy.addUserRestriction(admin, restriction);
        policy.clearUserRestriction(admin, restriction);
    }

    private static boolean inForce(Context context, String restriction) {
        return context.getSystemService(UserManager.class).hasUserRestriction(restriction);
    }

    /** Takes back everything close() did. */
    private static void open(Context context) {
        DevicePolicyManager policy = policy(context);
        ComponentName admin = AdminReceiver.name(context);
        step("lock packages", () -> policy.setLockTaskPackages(admin, new String[0]));
        step("SMS app", () -> smsApp(context, false));
        for (String restriction : RESTRICTIONS) step(restriction, () -> lift(context, restriction));
        step("home", () -> policy.clearPackagePersistentPreferredActivities(admin, context.getPackageName()));
        step("status bar", () -> policy.setStatusBarDisabled(admin, false));
        step("camera", () -> policy.setCameraDisabled(admin, false));
        step("keep app", () -> policy.setUninstallBlocked(admin, context.getPackageName(), false));
        if (Build.VERSION.SDK_INT >= 30) step("keep running", () -> policy.setUserControlDisabledPackages(admin, new ArrayList<>()));
        step("updates", () -> policy.setSystemUpdatePolicy(admin, null));
    }

    /** This app, plus the phone's built-in dialer, which Android always uses for emergency calls. */
    static String[] lockPackages(Context context) {
        TelecomManager telecom = context.getSystemService(TelecomManager.class); // Missing on some tablets.
        String builtIn = telecom == null ? null : telecom.getSystemDialerPackage();
        return builtIn == null || builtIn.equals(context.getPackageName())
            ? new String[] {context.getPackageName()} : new String[] {context.getPackageName(), builtIn};
    }

    /** Pins the app to the screen, or lets go. Only once this is the phone app, because choosing it opens a system window. */
    static void pin(Activity activity) {
        boolean pinned = activity.getSystemService(ActivityManager.class).getLockTaskModeState() != ActivityManager.LOCK_TASK_MODE_NONE;
        boolean may = policy(activity).isLockTaskPermitted(activity.getPackageName());
        boolean want = may && new Store(activity).locked() && isSetUp(activity);
        if (want && !pinned) step("pin", activity::startLockTask);
        if (!want && pinned) step("unpin", activity::stopLockTask);
    }

    private static void step(String name, Runnable action) {
        try { action.run(); } catch (RuntimeException error) { Log.w("OviraWork", "Phone lock step failed: " + name, error); }
    }
}
