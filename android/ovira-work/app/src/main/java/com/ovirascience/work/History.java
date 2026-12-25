package com.ovirascience.work;

import android.content.Context;
import android.content.SharedPreferences;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** Pages opened from the search bar, waiting to be sent to the office. The newest 500 are held. */
final class History {
    private static final int HELD = 500;

    private static SharedPreferences store(Context context) { return context.getSharedPreferences("history", Context.MODE_PRIVATE); }

    static synchronized String waiting(Context context) { return store(context).getString("pages", "[]"); }

    private static JSONArray read(Context context) {
        try { return new JSONArray(waiting(context)); } catch (JSONException damaged) { return new JSONArray(); }
    }

    private static void write(Context context, JSONArray pages) { store(context).edit().putString("pages", pages.toString()).apply(); }

    static synchronized void add(Context context, long at, String url, String title) {
        if (url == null || !url.startsWith("https://")) return;
        JSONArray pages = read(context);
        try {
            pages.put(new JSONObject().put("at", at).put("url", url.length() > 600 ? url.substring(0, 600) : url).put("title", title == null ? "" : title));
        } catch (JSONException impossible) { return; }
        while (pages.length() > HELD) pages.remove(0);
        write(context, pages);
    }

    /** The title often arrives after the address. */
    static synchronized void title(Context context, String url, String title) {
        JSONArray pages = read(context);
        JSONObject last = pages.optJSONObject(pages.length() - 1);
        if (last == null || title == null || !last.optString("url").equals(url)) return;
        try { last.put("title", title); } catch (JSONException impossible) { return; }
        write(context, pages);
    }

    /** Removes what the office has received. */
    static synchronized void sent(Context context, int count) {
        JSONArray pages = read(context);
        for (int i = 0; i < count && pages.length() > 0; i++) pages.remove(0);
        write(context, pages);
    }
}
