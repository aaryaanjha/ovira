package com.ovirascience.work;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.view.Gravity;
import android.webkit.CookieManager;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebStorage;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.LinearLayout;

/**
 * Google search from the home screen. A plain page with no way into the app or the device: no bridge,
 * no files, no downloads, secure addresses only, no account sign-in. Cookies and cache are cleared on closing.
 * The address of every page is noted for the owner (the rules say so) and cannot be cleared from the device.
 */
public final class SearchActivity extends Activity {
    private WebView web;

    static String address(String words) {
        return "https://www.google.com/search?safe=active&q=" + Uri.encode(words);
    }

    /** Google Maps shows the travel time and distance to an address. */
    static String directions(String place) {
        return "https://www.google.com/maps/dir/?api=1&destination=" + Uri.encode(place);
    }

    /** Signing in to personal accounts and messengers is not part of searching. */
    static boolean allowed(Uri address) {
        String host = String.valueOf(address.getHost()).toLowerCase(java.util.Locale.ROOT);
        return "https".equals(address.getScheme()) && !host.equals("accounts.google.com") && !host.equals("myactivity.google.com") && !host.equals("web.whatsapp.com") && !host.equals("web.telegram.org");
    }

    @SuppressLint("SetJavaScriptEnabled") // Search results need it; this page has no bridge into the app.
    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        LinearLayout page = new LinearLayout(this);
        page.setOrientation(LinearLayout.VERTICAL);
        Button close = new Button(this);
        close.setText("‹  Back to home");
        close.setAllCaps(false);
        close.setTextColor(Color.WHITE);
        close.setBackgroundColor(Color.parseColor("#2c3e42"));
        close.setGravity(Gravity.CENTER_VERTICAL | Gravity.START);
        close.setOnClickListener(view -> finish());
        page.addView(close, new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, Math.round(56 * getResources().getDisplayMetrics().density)));
        web = new WebView(this);
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        web.setWebViewClient(new WebViewClient() {
            @Override public void doUpdateVisitedHistory(WebView view, String url, boolean isReload) {
                if (!isReload) History.add(SearchActivity.this, System.currentTimeMillis(), url, view.getTitle());
            }
            @Override public void onPageFinished(WebView view, String url) { History.title(SearchActivity.this, url, view.getTitle()); }
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) { return !allowed(request.getUrl()); }
        });
        page.addView(web, new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, 0, 1));
        setContentView(page);
        String place = getIntent().getStringExtra("place"), words = getIntent().getStringExtra("words");
        String link = getIntent().getStringExtra("url");
        web.loadUrl(link != null && allowed(Uri.parse(link)) ? link : place != null ? directions(place) : address(words == null ? "" : words));
    }

    @Override public void onBackPressed() { if (web.canGoBack()) web.goBack(); else finish(); }

    @Override protected void onDestroy() {
        web.clearCache(true);
        CookieManager.getInstance().removeAllCookies(null);
        WebStorage.getInstance().deleteAllData();
        web.destroy();
        super.onDestroy();
    }
}
