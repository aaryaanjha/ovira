package com.ovirascience.work;

import android.net.Uri;
import android.telecom.Call;
import android.telecom.CallScreeningService;

/** Android asks here before the phone rings. Anyone but Ovira is turned away without a sound. */
public final class ScreeningService extends CallScreeningService {
    @Override public void onScreenCall(Call.Details details) {
        CallResponse.Builder answer = new CallResponse.Builder();
        if (details.getCallDirection() == Call.Details.DIRECTION_INCOMING && !mayRing(new Store(this), details)) {
            answer.setDisallowCall(true).setRejectCall(true).setSkipCallLog(true).setSkipNotification(true);
        }
        respondToCall(details, answer.build());
    }

    static boolean mayRing(Store store, Call.Details details) {
        if (System.currentTimeMillis() < store.openLineUntil()) return true;
        return Numbers.mayRing(number(details), store.allowed());
    }

    static String number(Call.Details details) {
        Uri handle = details.getHandle();
        return handle == null ? "" : handle.getSchemeSpecificPart();
    }
}
