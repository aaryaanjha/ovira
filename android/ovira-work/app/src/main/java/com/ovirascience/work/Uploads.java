package com.ovirascience.work;

import android.content.Context;
import java.io.File;
import java.io.IOException;
import java.io.RandomAccessFile;
import java.util.UUID;

/** Recordings on their way to the server. Each file is deleted from the phone once the server has it. */
final class Uploads {
    private static final int PIECE = 4 * 1024 * 1024; // The server accepts no more at once.
    private static final long WAIT_FOR_PHONE_RECORDER = 60000;

    private Uploads() {}

    static File folder(Context context) {
        File folder = new File(context.getFilesDir(), "recordings");
        folder.mkdirs();
        return folder;
    }

    /** Named by IDs and times only: kind_id_start_seconds. */
    static File shiftFile(Context context, long startedAt, long seconds) {
        return new File(folder(context), "shift_" + UUID.randomUUID() + "_" + startedAt + "_" + seconds + ".m4a");
    }
    static File callFile(Context context, String id) { return new File(folder(context), "call_" + id + "_0_0.m4a"); }
    /** This app's own recording of a call. It waits a minute, because the phone's own recorder is clearer. */
    static File ownCallFile(Context context, String id) { return new File(folder(context), "call_" + id + "_0_0.own"); }

    /** After a restart: a file that was still being written cannot be played. */
    static void clearBroken(Context context) {
        for (File file : files(context)) if (file.getName().endsWith(".part")) file.delete();
    }

    static void run(Context context) {
        Context app = context.getApplicationContext();
        App.FILES.execute(() -> {
            for (File file : files(app)) {
                String name = file.getName();
                if (name.endsWith(".own") && file.lastModified() < System.currentTimeMillis() - WAIT_FOR_PHONE_RECORDER) {
                    File ready = new File(file.getParentFile(), name.replace(".own", ".m4a"));
                    if (ready.exists()) { file.delete(); continue; }
                    if (file.renameTo(ready)) file = ready;
                }
                if (file.getName().endsWith(".m4a") && !send(app, file)) return; // No connection: later.
            }
        });
    }

    private static File[] files(Context context) {
        File[] files = folder(context).listFiles();
        return files == null ? new File[0] : files;
    }

    private static boolean send(Context context, File file) {
        String[] name = file.getName().replace(".m4a", "").split("_");
        int parts = (int) Math.max(1, (file.length() + PIECE - 1) / PIECE);
        try (RandomAccessFile in = new RandomAccessFile(file, "r")) {
            for (int part = 0; part < parts; part++) {
                byte[] bytes = new byte[(int) Math.min(PIECE, in.length() - (long) part * PIECE)];
                in.readFully(bytes);
                Api.Reply answer = new Api(context).audio("kind=" + name[0] + "&id=" + name[1] + "&startedAt=" + name[2] + "&seconds=" + name[3]
                    + "&part=" + part + "&parts=" + parts, bytes);
                if (refused(answer.status)) break; // It will never be accepted, so it does not stay on the phone.
                if (!answer.ok()) return false;
            }
        } catch (IOException | RuntimeException broken) { /* Not readable: remove it. */ }
        file.delete();
        return true;
    }

    static boolean refused(int status) { return status == 400 || status == 403 || status == 413; }
}
