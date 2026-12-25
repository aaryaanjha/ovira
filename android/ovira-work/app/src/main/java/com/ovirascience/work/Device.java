package com.ovirascience.work;

import android.app.Activity;
import android.content.Context;
import android.net.wifi.ScanResult;
import android.net.wifi.WifiConfiguration;
import android.net.wifi.WifiInfo;
import android.net.wifi.WifiManager;
import android.provider.Settings;
import android.view.WindowManager;
import java.util.LinkedHashMap;
import java.util.Map;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * The few settings a person still needs on a locked device, where Android's own are closed:
 * joining Wi-Fi and the screen's brightness. Volume stays on the device's buttons.
 */
final class Device {
    private Device() {}

    private static WifiManager wifi(Context context) { return context.getApplicationContext().getSystemService(WifiManager.class); }

    /** Networks nearby, strongest first. Android gives the list only while location is allowed and on. */
    @SuppressWarnings("deprecation") // The newer calls need Android 13.
    static String networks(Context context) throws JSONException {
        JSONArray list = new JSONArray();
        try {
            WifiManager wifi = wifi(context);
            if (!wifi.isWifiEnabled()) wifi.setWifiEnabled(true); // Only the device owner may.
            wifi.startScan();
            WifiInfo now = wifi.getConnectionInfo();
            String joined = now == null || now.getNetworkId() < 0 ? "" : now.getSSID().replaceAll("^\"|\"$", "");
            Map<String, ScanResult> found = new LinkedHashMap<>();
            wifi.getScanResults().stream().sorted((a, b) -> b.level - a.level).forEach(item -> { if (!item.SSID.isEmpty()) found.putIfAbsent(item.SSID, item); });
            for (ScanResult item : found.values()) list.put(new JSONObject().put("name", item.SSID)
                .put("secure", item.capabilities.contains("PSK") || item.capabilities.contains("SAE")).put("joined", item.SSID.equals(joined)));
        } catch (SecurityException closed) { /* No location permission yet: the list stays empty. */ }
        return list.toString();
    }

    /** Joins a network with a password, or an open one. Returns a problem or "". */
    @SuppressWarnings("deprecation") // Still the way for a device owner to add a network.
    static String join(Context context, String name, String password) {
        if (name.isEmpty()) return "Choose a network.";
        if (!password.isEmpty() && password.length() < 8) return "A Wi-Fi password has at least 8 characters.";
        WifiConfiguration network = new WifiConfiguration();
        network.SSID = "\"" + name + "\"";
        if (password.isEmpty()) network.allowedKeyManagement.set(WifiConfiguration.KeyMgmt.NONE);
        else network.preSharedKey = "\"" + password + "\"";
        try {
            WifiManager wifi = wifi(context);
            int id = wifi.addNetwork(network);
            if (id < 0 || !wifi.enableNetwork(id, true)) return "This network could not be joined. Ask the owner.";
            wifi.reconnect();
            return "";
        } catch (SecurityException notAllowed) { return "Joining Wi-Fi works only on a locked company device."; }
    }

    /** From 10 to 100 percent: never so dark that the screen cannot be read. */
    static void brightness(Activity activity, int percent) {
        int value = Math.max(10, Math.min(100, percent));
        if (PhoneLock.isOwner(activity)) try {
            PhoneLock.policy(activity).setSystemSetting(AdminReceiver.name(activity), Settings.System.SCREEN_BRIGHTNESS_MODE, "0");
            PhoneLock.policy(activity).setSystemSetting(AdminReceiver.name(activity), Settings.System.SCREEN_BRIGHTNESS, String.valueOf(value * 255 / 100));
        } catch (SecurityException ignored) { /* The window's own brightness below still works. */ }
        WindowManager.LayoutParams window = activity.getWindow().getAttributes();
        window.screenBrightness = value / 100f;
        activity.getWindow().setAttributes(window);
    }
}
