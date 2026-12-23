package com.ovirascience.work;

import android.Manifest;
import android.app.Activity;
import android.app.ActivityManager;
import android.app.admin.DevicePolicyManager;
import android.app.admin.SystemUpdatePolicy;
import android.app.role.RoleManager;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.os.Build;
import android.os.UserManager;
import android.telecom.TelecomManager;
import android.util.Log;
import java.util.ArrayList;
import java.util.List;

/**
 * The lock. On a phone set up as company-owned this app is the device owner: it is the only app that
 * opens, it cannot be removed, and settings, other apps, SMS, USB and resets are switched off. The
 * owner can lift it from the panel at any time (Unlock, or Give back for good).
 *
 * With another management service in charge (an MDM), the app still pins itself to the screen when
 * that service allows it.
 */
final class PhoneLock {
    static final String[] RESTRICTIONS = {
        UserManager.DISALLOW_SMS,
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
        UserManager.DISALLOW_OUTGOING_BEAM,
        UserManager.DISALLOW_CREATE_WINDOWS,
    };
    static final String[] PERMISSIONS = {
        Manifest.permission.CALL_PHONE, Manifest.permission.READ_PHONE_STATE,
        Manifest.permission.READ_CALL_LOG, Manifest.permission.WRITE_CALL_LOG,
    };

    private PhoneLock() {}

    static DevicePolicyManager policy(Context context) { return context.getSystemService(DevicePolicyManager.class); }
    static boolean isOwner(Context context) { return policy(context).isDeviceOwnerApp(context.getPackageName()); }
    static boolean isPhoneApp(Context context) { return context.getSystemService(RoleManager.class).isRoleHeld(RoleManager.ROLE_DIALER); }

    /** False on a tablet that cannot make calls. Client calls then ring the person's work phone. */
    static boolean canCall(Context context) { return context.getSystemService(RoleManager.class).isRoleAvailable(RoleManager.ROLE_DIALER); }
    static boolean isSetUp(Context context) { return !canCall(context) || isPhoneApp(context); }

    /** What the panel shows: "full", "kiosk" or "off". */
    static String state(Context context) {
        boolean pinned = context.getSystemService(ActivityManager.class).getLockTaskModeState() == ActivityManager.LOCK_TASK_MODE_LOCKED;
        return !pinned ? "off" : isOwner(context) ? "full" : "kiosk";
    }

    /** Follows the owner's decision from the panel. */
    static void follow(Context context, boolean locked, boolean released) {
        Store store = new Store(context);
        if (released && isOwner(context)) {
            store.locked(false);
            open(context);
            // From here on the phone is an ordinary phone again. Undoing this needs a new setup.
            policy(context).clearDeviceOwnerApp(context.getPackageName());
        } else if (store.locked() != locked) {
            store.locked(locked);
            apply(context);
        }
        MainActivity.refreshLock();
    }

    static void apply(Context context) {
        if (!isOwner(context)) return;
        if (new Store(context).locked()) close(context); else open(context);
    }

    private static void close(Context context) {
        DevicePolicyManager policy = policy(context);
        ComponentName admin = AdminReceiver.name(context);
        // Each step on its own: a phone maker that lacks one must not lose the rest.
        for (String permission : PERMISSIONS) step(permission, () ->
            policy.setPermissionGrantState(admin, context.getPackageName(), permission, DevicePolicyManager.PERMISSION_GRANT_STATE_GRANTED));
        if (Build.VERSION.SDK_INT >= 33) step("notifications", () -> policy.setPermissionGrantState(admin, context.getPackageName(),
            Manifest.permission.POST_NOTIFICATIONS, DevicePolicyManager.PERMISSION_GRANT_STATE_GRANTED));
        if (Build.VERSION.SDK_INT >= 34 && !isSetUp(context)) step("phone app", () -> policy.setDefaultDialerApplication(context.getPackageName()));
        step("lock packages", () -> policy.setLockTaskPackages(admin, lockPackages(context)));
        // The clock and battery, the lock screen, and the power menu (restart and emergency) stay.
        step("lock features", () -> policy.setLockTaskFeatures(admin, DevicePolicyManager.LOCK_TASK_FEATURE_SYSTEM_INFO
            | DevicePolicyManager.LOCK_TASK_FEATURE_KEYGUARD | DevicePolicyManager.LOCK_TASK_FEATURE_GLOBAL_ACTIONS));
        for (String restriction : RESTRICTIONS) step(restriction, () -> policy.addUserRestriction(admin, restriction));
        IntentFilter home = new IntentFilter(Intent.ACTION_MAIN);
        home.addCategory(Intent.CATEGORY_HOME);
        home.addCategory(Intent.CATEGORY_DEFAULT);
        step("home", () -> {
            policy.clearPackagePersistentPreferredActivities(admin, context.getPackageName());
            policy.addPersistentPreferredActivity(admin, home, new ComponentName(context, MainActivity.class));
        });
        step("status bar", () -> policy.setStatusBarDisabled(admin, true));
        step("camera", () -> policy.setCameraDisabled(admin, true));
        step("keep app", () -> policy.setUninstallBlocked(admin, context.getPackageName(), true));
        if (Build.VERSION.SDK_INT >= 30) step("keep running", () -> {
            List<String> self = new ArrayList<>();
            self.add(context.getPackageName());
            policy.setUserControlDisabledPackages(admin, self);
        });
        // Android updates install at night instead of interrupting a shift.
        step("updates", () -> policy.setSystemUpdatePolicy(admin, SystemUpdatePolicy.createWindowedInstallPolicy(60, 300)));
    }

    /** Takes back everything close() did. */
    private static void open(Context context) {
        DevicePolicyManager policy = policy(context);
        ComponentName admin = AdminReceiver.name(context);
        step("lock packages", () -> policy.setLockTaskPackages(admin, new String[0]));
        for (String restriction : RESTRICTIONS) step(restriction, () -> policy.clearUserRestriction(admin, restriction));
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
