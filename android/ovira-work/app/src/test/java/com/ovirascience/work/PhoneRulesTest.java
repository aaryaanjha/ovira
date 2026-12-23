package com.ovirascience.work;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;
import static org.robolectric.Shadows.shadowOf;

import android.app.admin.DevicePolicyManager;
import android.content.ComponentName;
import android.content.Context;
import android.os.UserManager;
import java.util.Arrays;
import java.util.Set;
import org.json.JSONArray;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.RuntimeEnvironment;
import org.robolectric.annotation.Config;

@RunWith(RobolectricTestRunner.class)
@Config(sdk = 34, application = android.app.Application.class)
public class PhoneRulesTest {
    private Context context;
    private DevicePolicyManager policy;
    private ComponentName admin;

    @Before public void start() {
        context = RuntimeEnvironment.getApplication();
        policy = PhoneLock.policy(context);
        admin = AdminReceiver.name(context);
    }

    @Test public void onlyEmergencyNumbersCanBeDialled() {
        for (String number : new String[] {"112", "100", "1 0 2", "1091"}) assertTrue(number, Numbers.isEmergency(number));
        for (String number : new String[] {"", null, "9876543210", "+91 98765 43210", "1121", "*#06#", "11", "112,9876543210"}) assertFalse("" + number, Numbers.isEmergency(number));
    }

    @Test public void onlyOviraNumbersMayRing() throws Exception {
        Set<String> allowed = Sync.keys(new JSONArray(Arrays.asList("+918045678900", "junk")));
        for (String number : new String[] {"+918045678900", "08045678900", "8045678900"}) assertTrue(number, Numbers.mayRing(number, allowed));
        for (String number : new String[] {"9876543210", "", null, "45678900", "Private"}) assertFalse("" + number, Numbers.mayRing(number, allowed));
        assertFalse("nothing may ring before the server has sent the list", Numbers.mayRing("8045678900", Sync.keys(null)));
    }

    @Test public void thePhoneKeepsOneSecretInTheFormTheServerExpects() {
        String secret = new Store(context).device();
        assertTrue(secret, secret.matches("[A-Za-z0-9_-]{43}"));
        assertEquals(secret, new Store(context).device());
    }

    @Test public void aCompanyOwnedPhoneIsLockedAndTheOwnerCanLiftIt() {
        shadowOf(policy).setDeviceOwner(admin);
        PhoneLock.apply(context);
        UserManager phone = context.getSystemService(UserManager.class);
        for (String restriction : PhoneLock.RESTRICTIONS) assertTrue(restriction, phone.hasUserRestriction(restriction));
        assertTrue(policy.isLockTaskPermitted(context.getPackageName()));

        PhoneLock.follow(context, false, false);
        for (String restriction : PhoneLock.RESTRICTIONS) assertFalse(restriction, phone.hasUserRestriction(restriction));
        assertFalse(policy.isLockTaskPermitted(context.getPackageName()));

        PhoneLock.follow(context, true, false);
        assertTrue(policy.isLockTaskPermitted(context.getPackageName()));

        PhoneLock.follow(context, true, true);
        // The test phone cannot give up ownership itself, but everything has to be lifted before that.
        for (String restriction : PhoneLock.RESTRICTIONS) assertFalse(restriction, phone.hasUserRestriction(restriction));
        assertFalse(policy.isLockTaskPermitted(context.getPackageName()));
    }

    @Test public void withoutCompanySetupNothingIsRestricted() {
        PhoneLock.apply(context);
        assertFalse(PhoneLock.isOwner(context));
        assertEquals("off", PhoneLock.state(context));
    }
}
