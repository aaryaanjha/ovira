package com.ovirascience.work;

import android.content.ContentUris;
import android.content.Context;
import android.database.Cursor;
import android.net.Uri;
import android.provider.MediaStore;
import android.util.Log;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.nio.file.Files;
import java.nio.file.StandardCopyOption;
import java.util.Locale;

/**
 * Collects what the phone maker's own call recorder saved during a client call. Its file name may
 * contain the client's number, so the name goes nowhere and the original is deleted. Phones whose
 * recorder does not run while Ovira Work is the phone app leave nothing to collect; then this
 * app's own recording is used.
 */
final class PhoneRecorder {
    private PhoneRecorder() {}

    static void collect(Context context, DirectCalls.Talk talk) {
        Store store = new Store(context);
        if (!talk.connected || talk.id.isEmpty() || !store.agreed() || !store.recordCalls() || !store.onShift()) return;
        App.FILES.execute(() -> {
            File own = Uploads.ownCallFile(context, talk.id);
            try {
                Uri found = null;
                // The recorder needs a moment to finish its file.
                for (int attempt = 0; attempt < 3 && found == null; attempt++) { Thread.sleep(4000); found = find(context, talk.createdAt); }
                if (talk.refused) own.delete();
                else if (found != null && copy(context, found, Uploads.callFile(context, talk.id))) own.delete();
                if (found != null) context.getContentResolver().delete(found, null, null);
            } catch (InterruptedException stop) { return; }
            catch (RuntimeException error) { Log.w("OviraWork", "The phone's own recording could not be used", error); }
            Uploads.run(context);
        });
    }

    private static Uri find(Context context, long since) {
        Uri audio = MediaStore.Audio.Media.EXTERNAL_CONTENT_URI;
        try (Cursor rows = context.getContentResolver().query(audio, new String[] {MediaStore.MediaColumns._ID, MediaStore.MediaColumns.RELATIVE_PATH},
            MediaStore.MediaColumns.DATE_ADDED + " >= ?", new String[] {String.valueOf(since / 1000)}, MediaStore.MediaColumns.DATE_ADDED + " DESC")) {
            while (rows != null && rows.moveToNext()) if (isCallFolder(rows.getString(1))) return ContentUris.withAppendedId(audio, rows.getLong(0));
        }
        return null;
    }

    /** Such as "Recordings/Call/" or "MIUI/sound_recorder/call_rec/". */
    static boolean isCallFolder(String folder) { return folder != null && folder.toLowerCase(Locale.ROOT).contains("call"); }

    private static boolean copy(Context context, Uri from, File to) {
        File part = new File(to.getPath() + ".part");
        try (InputStream in = context.getContentResolver().openInputStream(from)) {
            if (in == null || Files.copy(in, part.toPath(), StandardCopyOption.REPLACE_EXISTING) == 0) { part.delete(); return false; }
            return part.renameTo(to);
        } catch (IOException error) { part.delete(); return false; }
    }
}
