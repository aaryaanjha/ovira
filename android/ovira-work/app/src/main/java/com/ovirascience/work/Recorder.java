package com.ovirascience.work;

import android.Manifest;
import android.content.Context;
import android.content.pm.PackageManager;
import android.media.MediaRecorder;
import android.os.Handler;
import android.os.HandlerThread;
import android.util.Log;
import java.io.File;
import java.io.IOException;
import java.util.UUID;

/**
 * The microphone during a client call or a shift. It runs only when the owner switched recording on
 * and this person agreed on this phone, and it is never hidden: the app, the call screen and a
 * notice all say so, and the person can pause it. Emergency and unknown callers are not recorded.
 */
final class Recorder {
    private static final long PIECE = 3 * 60 * 1000; // A shift is saved in short files, so a crash loses little.
    private static final long KEEP_FREE = 300L * 1024 * 1024;
    private static final Handler THREAD;
    static {
        HandlerThread thread = new HandlerThread("recorder");
        thread.start();
        THREAD = new Handler(thread.getLooper());
    }

    /** What is being recorded now: "call_" with its ID, "shift" or nothing. */
    private static volatile String target = "";
    private static MediaRecorder microphone;
    private static File file;
    private static long startedAt;

    private Recorder() {}

    static boolean recording() { return !target.isEmpty(); }

    static boolean allowed(Context context) {
        return context.checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED;
    }

    /** Checks what should be recorded now, and starts or stops. Called whenever something changed. */
    static void update(Context context) {
        Context app = context.getApplicationContext();
        THREAD.post(() -> apply(app, false));
    }

    /** The microphone belongs to the shift: a client who rings at night is not recorded. */
    static String wanted(Store store, boolean inCall, DirectCalls.Talk talk) {
        if (!store.agreed() || !store.onShift()) return "";
        if (inCall) return store.recordCalls() && talk != null && talk.connected && !talk.refused && !talk.id.isEmpty() ? "call_" + talk.id : "";
        return store.recordShift() && !store.paused() ? "shift" : "";
    }

    private static void apply(Context context, boolean nextPiece) {
        String want = allowed(context) ? wanted(new Store(context), PhoneService.current != null, DirectCalls.current) : "";
        if (want.equals(target) && !nextPiece) return;
        boolean changed = !want.equals(target);
        stop(context);
        if (!want.isEmpty()) {
            target = want;
            if (changed) ShiftService.update(context); // Android needs the visible notice before the microphone.
            start(context);
        }
        if (changed) {
            ShiftService.update(context);
            CallActivity.refresh();
            MainActivity.recordingChanged();
        }
    }

    @SuppressWarnings("deprecation") // MediaRecorder(Context) needs Android 12.
    private static void start(Context context) {
        File folder = Uploads.folder(context);
        if (folder.getUsableSpace() < KEEP_FREE) { target = ""; return; }
        file = new File(folder, UUID.randomUUID() + ".part");
        MediaRecorder recorder = new MediaRecorder();
        try {
            recorder.setAudioSource(target.equals("shift") ? MediaRecorder.AudioSource.MIC : CallSource.pick(context));
            recorder.setOutputFormat(MediaRecorder.OutputFormat.MPEG_4);
            recorder.setAudioEncoder(MediaRecorder.AudioEncoder.AAC);
            recorder.setAudioChannels(1);
            recorder.setAudioSamplingRate(16000);
            recorder.setAudioEncodingBitRate(24000);
            recorder.setOutputFile(file.getPath());
            recorder.prepare();
            recorder.start();
            microphone = recorder;
            startedAt = System.currentTimeMillis();
            if (target.equals("shift")) THREAD.postDelayed(() -> { if (microphone == recorder) apply(context, true); }, PIECE);
        } catch (IOException | RuntimeException error) {
            Log.w("OviraWork", "The microphone could not start", error);
            recorder.release();
            file.delete();
            target = ""; // Tried again on the next check, at most 30 seconds later.
        }
    }

    private static void stop(Context context) {
        if (microphone != null) {
            boolean good = true;
            try { microphone.stop(); } catch (RuntimeException empty) { good = false; } // Nothing was recorded yet.
            microphone.release();
            microphone = null;
            if (!good) file.delete();
            else if (target.equals("shift")) {
                file.renameTo(Uploads.shiftFile(context, startedAt, (System.currentTimeMillis() - startedAt) / 1000));
                Uploads.run(context);
            } else file.renameTo(Uploads.ownCallFile(context, target.substring(5)));
        }
        target = "";
    }
}
