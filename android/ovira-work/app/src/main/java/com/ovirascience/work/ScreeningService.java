package com.ovirascience.work;

import android.net.Uri;
import android.telecom.Call;
import android.telecom.CallScreeningService;

/**
 * Android asks here before the phone rings. On an approved and locked phone everyone may ring, by
 * name or as "Unknown". Before that, and on any other phone, nobody can.
 */
public final class ScreeningService extends CallScreeningService {
    @Override public void onScreenCall(Call.Details details) {
        CallResponse.Builder answer = new CallResponse.Builder();
        if (details.getCallDirection() == Call.Details.DIRECTION_INCOMING && !mayRing(new Store(this))) {
            answer.setDisallowCall(true).setRejectCall(true).setSkipCallLog(true).setSkipNotification(true);
        }
        respondToCall(details, answer.build());
    }

    static boolean mayRing(Store store) {
        return store.sim() || System.currentTimeMillis() < store.openLineUntil();
    }

    static String number(Call.Details details) {
        Uri handle = details.getHandle();
        return handle == null ? "" : handle.getSchemeSpecificPart();
    }
}
