package com.ovirascience.work;

import android.Manifest;
import android.content.Context;
import android.content.pm.PackageManager;
import android.media.MediaRecorder;

/**
 * Which sound the app's call recorder can use. On Ovira's own OS the app is part of the system and
 * hears both sides of a SIM call. On an ordinary phone it hears only the microphone, so the client is
 * clear only on speaker.
 * This only picks the source. Recorder decides whether anything is recorded at all.
 */
final class CallSource {
    private CallSource() {}

    static boolean bothSides(Context context) {
        return context.checkSelfPermission(Manifest.permission.CAPTURE_AUDIO_OUTPUT) == PackageManager.PERMISSION_GRANTED;
    }

    static int pick(Context context) {
        return bothSides(context) ? MediaRecorder.AudioSource.VOICE_CALL : MediaRecorder.AudioSource.VOICE_RECOGNITION;
    }
}
