package com.ovirascience.work;

import android.content.Context;
import android.net.Uri;
import android.os.Bundle;
import android.os.UserManager;
import android.telecom.DisconnectCause;
import android.telecom.PhoneAccountHandle;
import android.telecom.TelecomManager;
import java.util.List;
import java.util.Set;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Calls on this phone's own SIM. The server hands over the number
 * of one call at a time. It stays in memory until that call ends: it is never saved, never given to
 * the app's page and never shown. For a client who rings, the server turns the number into a name.
 */
final class DirectCalls {
    static final String UNKNOWN = "Unknown";
    private static final long DIAL_WITHIN = 30000;

    /** One call: who it is, once known. */
    static final class Talk {
        final boolean incoming;
        final String number;
        final long createdAt = System.currentTimeMillis();
        volatile String id = "", name = "";
        volatile boolean asked, tried;
        /** Someone picked up; and the client did not want to be recorded. */
        volatile boolean connected, refused;
        Talk(boolean incoming, String number) { this.incoming = incoming; this.number = number; }
    }

    static volatile Talk current;

    private DirectCalls() {}

    /** Asks the server for the number of a call it just started, and dials. Returns a problem or "". */
    static String dial(Context context, String id, String name) throws JSONException {
        Api.Reply answer = new Api(context).post("dial", new JSONObject().put("id", id));
        String number = answer.data().optString("number");
        if (!answer.ok() || Numbers.key(number).length() != 10) {
            report(context, id, "failed", 0);
            return answer.json.optString("error", "This call could not be started. Try again.");
        }
        Talk talk = new Talk(false, number);
        talk.id = id;
        talk.name = name;
        talk.asked = true;
        current = talk;
        try {
            TelecomManager telecom = context.getSystemService(TelecomManager.class);
            Bundle extras = new Bundle();
            // With two SIMs and no default, Android would ask which one in a window that shows the number.
            List<PhoneAccountHandle> sims = telecom.getCallCapablePhoneAccounts();
            if (sims.isEmpty()) throw new IllegalStateException("no SIM");
            if (telecom.getDefaultOutgoingPhoneAccount("tel") == null) extras.putParcelable(TelecomManager.EXTRA_PHONE_ACCOUNT_HANDLE, sims.get(0));
            telecom.placeCall(Uri.fromParts("tel", number, null), extras);
            return "";
        } catch (SecurityException | IllegalStateException error) {
            current = null;
            report(context, id, "failed", 0);
            return error instanceof SecurityException ? "Allow phone calls first, then try again." : "This phone has no working SIM.";
        }
    }

    /** Whether an outgoing call is the one the person just started. Everything else is stopped. */
    static boolean expects(String number) {
        Talk talk = current;
        return talk != null && !talk.incoming && System.currentTimeMillis() - talk.createdAt < DIAL_WITHIN && Numbers.key(talk.number).equals(Numbers.key(number));
    }

    /** A call is ringing: find out who it is. Asks a few times, because the connection may be slow. */
    static void ringing(Context context, String number) {
        Talk talk = new Talk(true, number);
        current = talk;
        App.CALLS.execute(() -> {
            for (int attempt = 0; attempt < 3 && !ask(context, talk); attempt++) {
                talk.tried = true;
                CallActivity.refresh();
                try { Thread.sleep(1500); } catch (InterruptedException stop) { return; }
            }
            CallActivity.refresh();
            Recorder.update(context);
        });
    }

    /** A second caller who was turned away while the person was already talking. */
    static void missed(Context context, String number) {
        Talk talk = new Talk(true, number);
        App.CALLS.execute(() -> { if (ask(context, talk) && !talk.id.isEmpty()) report(context, talk.id, "busy", 0); });
    }

    static void ended(Context context, long connectedAt, DisconnectCause cause) {
        Talk talk = current;
        current = null;
        if (talk == null) return;
        long seconds = connectedAt > 0 ? Math.max(0, (System.currentTimeMillis() - connectedAt) / 1000) : 0;
        String status = outcome(connectedAt, cause);
        App.CALLS.execute(() -> {
            if (talk.incoming && !talk.asked) ask(context, talk);
            if (!talk.id.isEmpty()) report(context, talk.id, status, seconds);
            PhoneRecorder.collect(context, talk);
        });
    }

    static String outcome(long connectedAt, DisconnectCause cause) {
        if (connectedAt > 0) return "completed";
        int code = cause == null ? DisconnectCause.UNKNOWN : cause.getCode();
        return code == DisconnectCause.BUSY ? "busy" : code == DisconnectCause.ERROR || code == DisconnectCause.RESTRICTED ? "failed" : "no-answer";
    }

    private static boolean ask(Context context, Talk talk) {
        // Before the first unlock after a restart the sign-in cannot be read, so the caller stays unknown.
        if (!context.getSystemService(UserManager.class).isUserUnlocked()) return false;
        if (Numbers.digits(talk.number).isEmpty()) return talk.asked = true; // A private number.
        try {
            Api.Reply answer = new Api(context).post("caller", new JSONObject().put("number", talk.number));
            if (!answer.ok()) return false;
            talk.id = answer.data().optString("id");
            talk.name = answer.data().optString("name");
            return talk.asked = true;
        } catch (JSONException error) { return false; }
    }

    /** Kept until the server has it, so a call without internet still gets its result. Holds no number. */
    private static void report(Context context, String id, String status, long seconds) {
        new Store(context).addReport(id + "|" + status + "|" + seconds);
        sendReports(context);
        MainActivity.callEnded();
    }

    static synchronized void sendReports(Context context) {
        Store store = new Store(context);
        Set<String> reports = store.reports();
        for (String report : reports) {
            String[] parts = report.split("\\|");
            try {
                JSONObject result = new JSONObject().put("id", parts[0]);
                Api.Reply answer = parts[1].equals("sms") ? new Api(context).post("sms-sent", result.put("ok", parts[2].equals("1")))
                    : new Api(context).post("call-ended", result.put("status", parts[1]).put("seconds", Long.parseLong(parts[2])));
                // Refused for good (not just signed out): there is no point in asking again.
                if (answer.ok() || answer.status == 400 || answer.status == 403) store.removeReport(report);
            } catch (JSONException | RuntimeException broken) { store.removeReport(report); }
        }
    }
}
