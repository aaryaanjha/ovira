package com.ovirascience.work;

import android.app.Activity;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.drawable.GradientDrawable;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.telecom.Call;
import android.telecom.CallAudioState;
import android.telecom.VideoProfile;
import android.view.Gravity;
import android.view.View;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.Chronometer;
import android.widget.LinearLayout;
import android.widget.TextView;

/** The call screen: who it is (by name, or "Unknown"), answer, mute, speaker and end. Never a number. */
public final class CallActivity extends Activity {
    private static final String WAITING = "Client call";
    private static CallActivity open;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private TextView name, status;
    private Chronometer clock;
    private Button answer, decline, mute, speaker, end, noRecording;
    private TextView recording;

    static void refresh() {
        CallActivity screen = open;
        if (screen != null) screen.handler.post(screen::draw);
    }

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        open = this;
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        LinearLayout page = new LinearLayout(this);
        page.setOrientation(LinearLayout.VERTICAL);
        page.setGravity(Gravity.CENTER_HORIZONTAL);
        page.setBackgroundColor(Color.parseColor("#2c3e42"));
        page.setPadding(dp(24), dp(96), dp(24), dp(48));
        page.addView(text("OVIRA", 14, "#c5a059"));
        name = text(WAITING, 32, "#ffffff");
        page.addView(name);
        status = text("", 18, "#cfdcdf");
        page.addView(status);
        clock = new Chronometer(this);
        clock.setTextSize(20);
        clock.setTextColor(Color.WHITE);
        page.addView(clock);
        recording = text("● Recording. Tell the client.", 18, "#ff9b8a");
        page.addView(recording);
        noRecording = button("Client says no: stop and delete", "#4a707a", view -> {
            if (DirectCalls.current != null) DirectCalls.current.refused = true;
            Recorder.update(this);
        });
        page.addView(noRecording, new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, dp(56)));
        page.addView(new View(this), new LinearLayout.LayoutParams(1, 0, 1));
        LinearLayout tools = row();
        mute = button("Mute", "#4a707a", view -> { PhoneService phone = PhoneService.running; if (phone != null) phone.setMuted(!muted()); });
        speaker = button("Speaker", "#4a707a", view -> {
            PhoneService phone = PhoneService.running;
            if (phone != null) phone.setAudioRoute(onSpeaker() ? CallAudioState.ROUTE_WIRED_OR_EARPIECE : CallAudioState.ROUTE_SPEAKER);
        });
        tools.addView(mute, share());
        tools.addView(speaker, share());
        page.addView(tools);
        LinearLayout actions = row();
        decline = button("Decline", "#b3402e", view -> { if (PhoneService.current != null) PhoneService.current.reject(false, null); });
        answer = button("Answer", "#2f7d4f", view -> { if (PhoneService.current != null) PhoneService.current.answer(VideoProfile.STATE_AUDIO_ONLY); });
        end = button("End call", "#b3402e", view -> { if (PhoneService.current != null) PhoneService.current.disconnect(); });
        actions.addView(decline, share());
        actions.addView(answer, share());
        actions.addView(end, share());
        page.addView(actions);
        setContentView(page);
        draw();
    }

    @Override protected void onNewIntent(Intent intent) { super.onNewIntent(intent); name.setText(WAITING); draw(); }
    @Override protected void onDestroy() { if (open == this) open = null; handler.removeCallbacksAndMessages(null); super.onDestroy(); }
    @Override public void onBackPressed() { /* The call screen stays until the call ends. */ }

    private static boolean muted() {
        PhoneService phone = PhoneService.running;
        return phone != null && phone.getCallAudioState() != null && phone.getCallAudioState().isMuted();
    }
    private static boolean onSpeaker() {
        PhoneService phone = PhoneService.running;
        return phone != null && phone.getCallAudioState() != null && phone.getCallAudioState().getRoute() == CallAudioState.ROUTE_SPEAKER;
    }

    @SuppressWarnings("deprecation") // Call.getDetails().getState() needs Android 12.
    private void draw() {
        Call call = PhoneService.current;
        if (call == null) { finishAndRemoveTask(); return; }
        int state = call.getState();
        boolean incoming = call.getDetails().getCallDirection() == Call.Details.DIRECTION_INCOMING;
        boolean ringing = state == Call.STATE_RINGING, active = state == Call.STATE_ACTIVE;
        DirectCalls.Talk talk = DirectCalls.current;
        String number = ScreeningService.number(call.getDetails());
        if (!incoming && Numbers.isEmergency(number)) name.setText("Emergency " + Numbers.digits(number));
        else if (talk != null) name.setText(!talk.name.isEmpty() ? talk.name : talk.asked || talk.tried ? DirectCalls.UNKNOWN : WAITING);
        else if (!incoming) name.setText(DirectCalls.UNKNOWN);
        else name.setText("Incoming call"); // Emergency services ringing back.
        status.setText(ringing ? "Ringing" : active ? "Connected" : state == Call.STATE_DISCONNECTED || state == Call.STATE_DISCONNECTING ? "Call ended" : "Connecting");
        if (active && clock.getVisibility() != View.VISIBLE) { clock.setBase(SystemClock.elapsedRealtime()); clock.start(); }
        clock.setVisibility(active ? View.VISIBLE : View.INVISIBLE);
        answer.setVisibility(ringing ? View.VISIBLE : View.GONE);
        decline.setVisibility(ringing ? View.VISIBLE : View.GONE);
        end.setVisibility(ringing ? View.GONE : View.VISIBLE);
        mute.setVisibility(ringing ? View.INVISIBLE : View.VISIBLE);
        speaker.setVisibility(ringing ? View.INVISIBLE : View.VISIBLE);
        // Said as soon as it may start, so the person can tell the client in the first sentence.
        boolean records = active && Recorder.allowed(this) && !Recorder.wanted(new Store(this), true, talk).isEmpty();
        recording.setVisibility(records ? View.VISIBLE : View.INVISIBLE);
        noRecording.setVisibility(records ? View.VISIBLE : View.INVISIBLE);
        mute.setText(muted() ? "Muted" : "Mute");
        mute.setSelected(muted());
        speaker.setText(onSpeaker() ? "Speaker on" : "Speaker");
    }

    private int dp(int value) { return Math.round(value * getResources().getDisplayMetrics().density); }

    private TextView text(String value, int size, String colour) {
        TextView view = new TextView(this);
        view.setText(value);
        view.setTextSize(size);
        view.setTextColor(Color.parseColor(colour));
        view.setGravity(Gravity.CENTER);
        view.setPadding(0, dp(6), 0, dp(6));
        return view;
    }

    private LinearLayout row() {
        LinearLayout row = new LinearLayout(this);
        row.setPadding(0, dp(12), 0, dp(12));
        return row;
    }

    private LinearLayout.LayoutParams share() {
        LinearLayout.LayoutParams share = new LinearLayout.LayoutParams(0, dp(64), 1);
        share.setMargins(dp(8), 0, dp(8), 0);
        return share;
    }

    private Button button(String label, String colour, View.OnClickListener action) {
        Button button = new Button(this);
        button.setText(label);
        button.setTextSize(18);
        button.setAllCaps(false);
        button.setTextColor(Color.WHITE);
        GradientDrawable shape = new GradientDrawable();
        shape.setColor(Color.parseColor(colour));
        shape.setCornerRadius(dp(32));
        button.setBackground(shape);
        button.setOnClickListener(action);
        return button;
    }
}
