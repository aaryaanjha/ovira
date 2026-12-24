package com.ovirascience.work;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.provider.Telephony;
import android.telephony.SmsMessage;

/** An SMS arrived. As the phone's SMS app this is the only place it goes to. */
public final class SmsReceiver extends BroadcastReceiver {
    @Override public void onReceive(Context context, Intent intent) {
        if (!Telephony.Sms.Intents.SMS_DELIVER_ACTION.equals(intent.getAction())) return;
        StringBuilder text = new StringBuilder();
        String from = "";
        SmsMessage[] parts = Telephony.Sms.Intents.getMessagesFromIntent(intent);
        for (SmsMessage part : parts == null ? new SmsMessage[0] : parts) {
            if (part == null) continue;
            if (part.getOriginatingAddress() != null) from = part.getOriginatingAddress();
            if (part.getMessageBody() != null) text.append(part.getMessageBody());
        }
        String number = from, words = text.toString();
        PendingResult done = goAsync();
        App.CALLS.execute(() -> { try { Texts.received(context.getApplicationContext(), number, words); } finally { done.finish(); } });
    }
}
