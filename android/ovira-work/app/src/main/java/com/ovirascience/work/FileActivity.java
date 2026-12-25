package com.ovirascience.work;

import android.app.Activity;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Color;
import android.graphics.pdf.PdfRenderer;
import android.os.Bundle;
import android.os.ParcelFileDescriptor;
import android.util.Base64;
import android.view.Gravity;
import android.widget.Button;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;

/** Shows one file the office shared (a PDF or a picture) inside the app. It cannot be saved or sent on. */
public final class FileActivity extends Activity {
    /** Handed over in memory: too large for an Intent, and never written where another app could read it. */
    static volatile String content = "", title = "", type = "";
    private static final int PAGES = 30;

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        LinearLayout page = new LinearLayout(this);
        page.setOrientation(LinearLayout.VERTICAL);
        page.setBackgroundColor(Color.parseColor("#2c3e42"));
        Button close = new Button(this);
        close.setText("‹  " + title);
        close.setAllCaps(false);
        close.setTextColor(Color.WHITE);
        close.setBackgroundColor(Color.parseColor("#2c3e42"));
        close.setGravity(Gravity.CENTER_VERTICAL | Gravity.START);
        close.setOnClickListener(view -> finish());
        page.addView(close, new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, Math.round(56 * getResources().getDisplayMetrics().density)));
        LinearLayout pages = new LinearLayout(this);
        pages.setOrientation(LinearLayout.VERTICAL);
        ScrollView scroll = new ScrollView(this);
        scroll.addView(pages);
        page.addView(scroll, new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, 0, 1));
        setContentView(page);
        try {
            byte[] bytes = Base64.decode(content, Base64.DEFAULT);
            if (type.equals("application/pdf")) pdf(bytes, pages);
            else {
                Bitmap picture = BitmapFactory.decodeByteArray(bytes, 0, bytes.length);
                if (picture == null) throw new IOException("Not a picture");
                show(picture, pages);
            }
        } catch (IOException | RuntimeException broken) {
            TextView problem = new TextView(this);
            problem.setText("This file could not be opened.");
            problem.setTextColor(Color.WHITE);
            pages.addView(problem);
        }
    }

    private void pdf(byte[] bytes, LinearLayout pages) throws IOException {
        File file = File.createTempFile("shared", ".pdf", getCacheDir());
        try {
            try (FileOutputStream out = new FileOutputStream(file)) { out.write(bytes); }
            try (PdfRenderer document = new PdfRenderer(ParcelFileDescriptor.open(file, ParcelFileDescriptor.MODE_READ_ONLY))) {
                int width = Math.min(1400, getResources().getDisplayMetrics().widthPixels);
                for (int i = 0; i < Math.min(PAGES, document.getPageCount()); i++) {
                    try (PdfRenderer.Page one = document.openPage(i)) {
                        Bitmap picture = Bitmap.createBitmap(width, width * one.getHeight() / one.getWidth(), Bitmap.Config.ARGB_8888);
                        picture.eraseColor(Color.WHITE);
                        one.render(picture, null, null, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY);
                        show(picture, pages);
                    }
                }
            }
        } finally { file.delete(); }
    }

    private void show(Bitmap picture, LinearLayout pages) {
        ImageView view = new ImageView(this);
        view.setImageBitmap(picture);
        view.setAdjustViewBounds(true);
        view.setPadding(0, 0, 0, 12);
        pages.addView(view, new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT));
    }
}
