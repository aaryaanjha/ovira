package com.ovirascience.work;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;
import static org.robolectric.Shadows.shadowOf;

import android.app.admin.DevicePolicyManager;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Looper;
import android.os.Process;
import android.os.UserManager;
import android.provider.Settings;
import android.telecom.DisconnectCause;
import java.time.Duration;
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

    @Test public void aDeviceThatIsGivenBackGoesBackToItsOwnHomeAndPhoneApps() {
        shadowOf(policy).setDeviceOwner(admin);
        new Store(context).locked(true);
        PhoneLock.apply(context);
        for (String name : new String[] {PhoneLock.HOME, PhoneLock.CALLS_APP})
            assertEquals(name, PackageManager.COMPONENT_ENABLED_STATE_DEFAULT, context.getPackageManager().getComponentEnabledSetting(PhoneLock.alias(context, name)));
        PhoneLock.follow(context, false, true);
        for (String restriction : PhoneLock.RESTRICTIONS) assertFalse(restriction, context.getSystemService(UserManager.class).hasUserRestriction(restriction));
        for (String name : new String[] {PhoneLock.HOME, PhoneLock.CALLS_APP})
            assertEquals(name, PackageManager.COMPONENT_ENABLED_STATE_DISABLED, context.getPackageManager().getComponentEnabledSetting(PhoneLock.alias(context, name)));
    }

    @Test public void ownershipIsDroppedOnlyAfterTheLiftedLockHadTimeToBeSaved() {
        shadowOf(policy).setDeviceOwner(admin);
        Store store = new Store(context);
        store.locked(true);
        PhoneLock.apply(context);
        PhoneLock.follow(context, false, true);
        for (String restriction : PhoneLock.RESTRICTIONS) assertFalse("lifted at once: " + restriction, context.getSystemService(UserManager.class).hasUserRestriction(restriction));
        assertTrue("but the app is still the owner", store.releasing());
        assertTrue("the call history is left alone from now on", store.givenBack());
        shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(PhoneLock.RELEASE_WAIT / 2));
        PhoneLock.follow(context, false, true);
        assertTrue(store.releasing());
        // A restart in between: the wait begins again.
        Settings.Global.putInt(context.getContentResolver(), Settings.Global.BOOT_COUNT, 7);
        PhoneLock.apply(context);
        assertTrue(store.releasing());
        shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(PhoneLock.RELEASE_WAIT + 1000));
        assertFalse("then ownership is dropped without another check-in", store.releasing());
    }

    @Test public void aRestrictionStillInForceKeepsOwnershipUntilItIsGone() {
        shadowOf(policy).setDeviceOwner(admin);
        Store store = new Store(context);
        PhoneLock.follow(context, false, true);
        // As after a power cut: the restriction is on again although the app had lifted it.
        UserManager phone = context.getSystemService(UserManager.class);
        shadowOf(phone).setUserRestriction(Process.myUserHandle(), UserManager.DISALLOW_BLUETOOTH, true);
        shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(PhoneLock.RELEASE_WAIT + 1000));
        assertTrue("not let go with one still on", store.releasing());
        assertFalse("and it was lifted again", phone.hasUserRestriction(UserManager.DISALLOW_BLUETOOTH));
        shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(PhoneLock.RELEASE_WAIT + 1000));
        assertFalse(store.releasing());
    }

    @Test public void theOwnerCanKeepADeviceBeforeItIsLetGo() {
        shadowOf(policy).setDeviceOwner(admin);
        Store store = new Store(context);
        store.locked(true);
        PhoneLock.follow(context, false, true);
        PhoneLock.follow(context, true, false);
        assertFalse(store.releasing());
        assertFalse(store.givenBack());
        assertTrue(store.locked());
        shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(PhoneLock.RELEASE_WAIT + 1000));
        assertTrue("still locked", context.getSystemService(UserManager.class).hasUserRestriction(UserManager.DISALLOW_INSTALL_APPS));
    }

    @Test public void aLockedDeviceOpensTheAppByItselfAfterARestart() {
        Intent boot = new Intent(Intent.ACTION_BOOT_COMPLETED);
        new Store(context).locked(true);
        new BootReceiver().onReceive(context, boot);
        assertNull("an ordinary phone is left alone", shadowOf(RuntimeEnvironment.getApplication()).getNextStartedActivity());
        shadowOf(policy).setDeviceOwner(admin);
        new BootReceiver().onReceive(context, boot);
        assertEquals(MainActivity.class.getName(), shadowOf(RuntimeEnvironment.getApplication()).getNextStartedActivity().getComponent().getClassName());
        new Store(context).locked(false);
        new BootReceiver().onReceive(context, boot);
        assertNull("an unlocked device keeps its own home screen", shadowOf(RuntimeEnvironment.getApplication()).getNextStartedActivity());
    }

    @Test public void onlyEmergencyNumbersCanBeDialled() {
        for (String number : new String[] {"112", "100", "1 0 2", "1091"}) assertTrue(number, Numbers.isEmergency(number));
        for (String number : new String[] {"", null, "9876543210", "+91 98765 43210", "1121", "*#06#", "11", "112,9876543210"}) assertFalse("" + number, Numbers.isEmergency(number));
    }

    @Test public void nobodyRingsUntilTheServerAllowsTheSim() {
        Store store = new Store(context);
        assertFalse(ScreeningService.mayRing(store));
        store.openLineUntil(System.currentTimeMillis() + 60000);
        assertTrue("emergency services may ring back", ScreeningService.mayRing(store));
        store.openLineUntil(0);
        store.sim(true);
        assertTrue(ScreeningService.mayRing(store));
    }

    @Test public void nothingIsRecordedWithoutTheSwitchAndThePersonsYes() {
        Store store = new Store(context);
        DirectCalls.Talk talk = new DirectCalls.Talk(false, "+919876543210");
        talk.id = "abc";
        talk.connected = true;
        store.onShift(true);
        assertEquals("", Recorder.wanted(store, false, null));
        store.recording(true, true, false);
        assertEquals("the person has not agreed", "", Recorder.wanted(store, false, null));
        store.recording(true, true, true);
        assertEquals("shift", Recorder.wanted(store, false, null));
        assertEquals("call_abc", Recorder.wanted(store, true, talk));
        assertEquals("an emergency call is never recorded", "", Recorder.wanted(store, true, null));
        talk.refused = true;
        assertEquals("the client said no", "", Recorder.wanted(store, true, talk));
        store.paused(true);
        assertEquals("", Recorder.wanted(store, false, null));
        store.onShift(false);
        store.onShift(true);
        assertEquals("a pause ends with the shift", "shift", Recorder.wanted(store, false, null));
        store.recording(true, false, true);
        assertEquals("", Recorder.wanted(store, false, null));
    }

    @Test public void outsideAShiftNotEvenACallIsRecorded() {
        Store store = new Store(context);
        DirectCalls.Talk talk = new DirectCalls.Talk(true, "+919876543210");
        talk.id = "abc";
        talk.connected = true;
        store.recording(true, true, true);
        assertEquals("", Recorder.wanted(store, true, talk));
        assertEquals("", Recorder.wanted(store, false, null));
        store.onShift(true);
        assertEquals("call_abc", Recorder.wanted(store, true, talk));
    }

    @Test public void locationNeedsTheYesAndSaysSoOutsideAShift() {
        Store store = new Store(context);
        store.token("signed-in");
        org.robolectric.Shadows.shadowOf(RuntimeEnvironment.getApplication()).grantPermissions(android.Manifest.permission.ACCESS_FINE_LOCATION);
        assertEquals("", ShiftService.wanted(context));
        store.locate(true);
        assertEquals("+location", ShiftService.wanted(context));
        store.onShift(true);
        assertEquals("shift+location", ShiftService.wanted(context));
        store.addPlace("one");
        store.addPlace("two");
        store.removePlaces(java.util.Collections.singletonList("one"));
        assertEquals(java.util.Collections.singleton("two"), store.places());
        store.locate(false);
        assertEquals("shift", ShiftService.wanted(context));
        assertTrue("taking the yes back deletes what was not sent", store.places().isEmpty());
        store.locate(true);
        store.token("");
        assertFalse(Whereabouts.wanted(context));
    }

    @Test public void theLocationServiceStartsAndStops() {
        Store store = new Store(context);
        store.token("signed-in");
        store.locate(true);
        org.robolectric.Shadows.shadowOf(RuntimeEnvironment.getApplication()).grantPermissions(android.Manifest.permission.ACCESS_FINE_LOCATION);
        android.location.LocationManager manager = context.getSystemService(android.location.LocationManager.class);
        org.robolectric.android.controller.ServiceController<ShiftService> service = org.robolectric.Robolectric.buildService(ShiftService.class).create().startCommand(0, 1);
        assertFalse(shadowOf(manager).getRequestLocationUpdateListeners().isEmpty());
        store.locate(false);
        service.startCommand(0, 2);
        assertTrue(shadowOf(manager).getRequestLocationUpdateListeners().isEmpty());
    }

    @Test public void onePlaceEveryFewMinutes() {
        long now = System.currentTimeMillis() + 86400000L;
        assertTrue(Whereabouts.isNew(now));
        assertFalse(Whereabouts.isNew(now + 60000));
        assertTrue(Whereabouts.isNew(now + Whereabouts.EVERY));
    }

    @Test public void aReceivedSmsWaitsUntilTheServerHasIt() {
        Store store = new Store(context);
        store.addSms("one");
        store.addSms("two");
        store.removeSms("one");
        assertEquals(java.util.Collections.singleton("two"), new Store(context).sms());
    }

    @Test public void onlyCallRecordingFoldersAreCollected() {
        for (String folder : new String[] {"Recordings/Call/", "MIUI/sound_recorder/call_rec/", "Music/Recordings/Call Recordings/"}) assertTrue(folder, PhoneRecorder.isCallFolder(folder));
        for (String folder : new String[] {"Music/", "Recordings/Voice Recorder/", null}) assertFalse("" + folder, PhoneRecorder.isCallFolder(folder));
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
        // Location is granted here for the Wi-Fi list (checked on a device; this test phone cannot grant). It shares nothing.
        assertFalse(new Store(context).locate());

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

    @Test public void onlyTheCallThatWasJustStartedMayGoOut() {
        assertFalse(DirectCalls.expects("9876543210"));
        DirectCalls.current = new DirectCalls.Talk(false, "+919876543210");
        assertTrue(DirectCalls.expects("09876543210"));
        assertFalse(DirectCalls.expects("9876543211"));
        assertFalse(DirectCalls.expects(""));
        DirectCalls.current = new DirectCalls.Talk(true, "+919876543210");
        assertFalse("a client who rings does not open the line for calling out", DirectCalls.expects("9876543210"));
        DirectCalls.current = null;
    }

    @Test public void callResultsAreKeptWithoutANumberUntilTheServerHasThem() {
        Store store = new Store(context);
        store.addReport("a|completed|65");
        store.addReport("b|busy|0");
        store.removeReport("a|completed|65");
        assertEquals(java.util.Collections.singleton("b|busy|0"), new Store(context).reports());
        assertEquals("completed", DirectCalls.outcome(1, null));
        assertEquals("busy", DirectCalls.outcome(0, new DisconnectCause(DisconnectCause.BUSY)));
        assertEquals("no-answer", DirectCalls.outcome(0, new DisconnectCause(DisconnectCause.MISSED)));
    }

    @Test public void withoutCompanySetupNothingIsRestricted() {
        PhoneLock.apply(context);
        assertFalse(PhoneLock.isOwner(context));
        assertEquals("off", PhoneLock.state(context));
    }

    @Test public void everyEmergencyLineCanBeDialledHoweverItIsTyped() {
        for (String number : Numbers.EMERGENCY) for (String typed : new String[] {number, " " + number, number.charAt(0) + "-" + number.substring(1)}) assertTrue(typed, Numbers.isEmergency(typed));
    }

    @Test public void numbersThatOnlyLookLikeAnEmergencyLineAreRefused() {
        for (String number : new String[] {"0112", "1120", "112112", "+91112", "198", "139", "1800112112", "99112", "**21*112#9", "10", "1", " ", "abc"}) assertFalse(number, Numbers.isEmergency(number));
    }

    @Test public void oneClientIsRecognisedInEveryWayANumberIsWritten() {
        for (String number : new String[] {"9876543210", "09876543210", "+919876543210", "+91 98765-43210", "0091 98765 43210", "(98765) 43210"}) assertEquals(number, "9876543210", Numbers.key(number));
        assertEquals("", Numbers.key(null));
        assertEquals("140", Numbers.key("140"));
    }

    @Test public void noTwoClientsAreMixedUp() {
        DirectCalls.current = new DirectCalls.Talk(false, "+919876543210");
        for (String number : new String[] {null, "", "987654321", "98765432100", "8876543210", "112", "*21*9876543210#1"}) assertFalse("" + number, DirectCalls.expects(number));
        DirectCalls.current = null;
        assertFalse(DirectCalls.expects("9876543210"));
    }

    @Test public void everyEndOfACallHasAResult() {
        assertEquals("completed", DirectCalls.outcome(5, new DisconnectCause(DisconnectCause.ERROR)));
        assertEquals("failed", DirectCalls.outcome(0, new DisconnectCause(DisconnectCause.ERROR)));
        assertEquals("failed", DirectCalls.outcome(0, new DisconnectCause(DisconnectCause.RESTRICTED)));
        for (int cause : new int[] {DisconnectCause.UNKNOWN, DisconnectCause.LOCAL, DisconnectCause.REMOTE, DisconnectCause.CANCELED, DisconnectCause.REJECTED}) assertEquals("no-answer", DirectCalls.outcome(0, new DisconnectCause(cause)));
        assertEquals("no-answer", DirectCalls.outcome(0, null));
    }

    @Test public void aLongSmsCountsAsSentOnlyWithAllItsParts() {
        Texts.expect("long", 3);
        Texts.partSent(context, "long", true);
        Texts.partSent(context, "long", true);
        assertTrue(new Store(context).reports().isEmpty());
        Texts.partSent(context, "long", true);
        assertEquals(java.util.Collections.singleton("long|sms|1"), new Store(context).reports());
    }

    @Test public void anSmsWithOneLostPartIsReportedOnceAsNotSent() {
        Texts.expect("lost", 3);
        Texts.partSent(context, "lost", true);
        Texts.partSent(context, "lost", false);
        Texts.partSent(context, "lost", true);
        assertEquals(java.util.Collections.singleton("lost|sms|0"), new Store(context).reports());
    }

    @Test public void theLineForEmergencyServicesClosesByItself() {
        Store store = new Store(context);
        store.openLineUntil(System.currentTimeMillis() - 1);
        assertFalse(ScreeningService.mayRing(store));
    }

    @Test public void anUnknownCallerIsNeverRecorded() {
        Store store = new Store(context);
        store.onShift(true);
        store.recording(true, true, true);
        DirectCalls.Talk stranger = new DirectCalls.Talk(true, "+919876543210");
        stranger.connected = true;
        assertEquals("", Recorder.wanted(store, true, stranger));
    }

    @Test public void aCallIsNotRecordedBeforeSomeonePicksUp() {
        Store store = new Store(context);
        store.onShift(true);
        store.recording(true, false, true);
        DirectCalls.Talk talk = new DirectCalls.Talk(false, "+919876543210");
        talk.id = "abc";
        assertEquals("", Recorder.wanted(store, true, talk));
        talk.connected = true;
        assertEquals("call_abc", Recorder.wanted(store, true, talk));
    }

    @Test public void nothingIsRecordedAfterTheShift() {
        Store store = new Store(context);
        store.recording(true, true, true);
        store.onShift(true);
        store.onShift(false);
        assertEquals("", Recorder.wanted(store, false, null));
    }

    @Test public void waitingWorkSurvivesARestart() {
        new Store(context).addReport("a|completed|5");
        new Store(context).addSms("one");
        assertEquals(1, new Store(context).reports().size());
        assertEquals(1, new Store(context).sms().size());
    }

    @Test public void theLockIsAppliedAgainAfterEveryStart() {
        shadowOf(policy).setDeviceOwner(admin);
        PhoneLock.apply(context);
        PhoneLock.apply(context);
        assertTrue(PhoneLock.isOwner(context));
        assertTrue(policy.isLockTaskPermitted(context.getPackageName()));
    }

    @Test public void noOtherAppMayTakeTheScreen() {
        shadowOf(policy).setDeviceOwner(admin);
        PhoneLock.apply(context);
        for (String other : new String[] {"com.whatsapp", "com.android.chrome", "com.google.android.dialer", "com.google.android.apps.messaging", "com.google.android.gm", "com.android.vending"}) assertFalse(other, policy.isLockTaskPermitted(other));
    }

    @Test public void onlyTheTestBuildCanBeReachedFromAComputer() {
        shadowOf(policy).setDeviceOwner(admin);
        context.getApplicationInfo().flags |= android.content.pm.ApplicationInfo.FLAG_TEST_ONLY;
        PhoneLock.apply(context);
        UserManager phone = context.getSystemService(UserManager.class);
        for (String restriction : PhoneLock.RESTRICTIONS)
            assertEquals(restriction, !restriction.equals(UserManager.DISALLOW_DEBUGGING_FEATURES) && !restriction.equals(UserManager.DISALLOW_FACTORY_RESET), phone.hasUserRestriction(restriction));
    }

    @Test public void bluetoothIsOffOnACompanyDevice() {
        shadowOf(policy).setDeviceOwner(admin);
        PhoneLock.apply(context);
        UserManager phone = context.getSystemService(UserManager.class);
        assertTrue(phone.hasUserRestriction(UserManager.DISALLOW_BLUETOOTH));
        assertTrue(phone.hasUserRestriction(UserManager.DISALLOW_CONFIG_BLUETOOTH));
    }

    @Test public void searchedPagesWaitUntilTheOfficeHasThem() throws org.json.JSONException {
        History.add(context, 1000, "http://not-secure.example", "no");
        History.add(context, 2000, "https://example.org/a", null);
        History.add(context, 3000, "https://example.org/" + new String(new char[900]).replace('\0', 'x'), "long");
        History.title(context, "https://example.org/a", "not the last page");
        org.json.JSONArray pages = new org.json.JSONArray(History.waiting(context));
        assertEquals(2, pages.length());
        assertEquals("", pages.getJSONObject(0).getString("title"));
        assertEquals(600, pages.getJSONObject(1).getString("url").length());
        History.sent(context, 1);
        assertEquals(1, new org.json.JSONArray(History.waiting(context)).length());
        History.sent(context, 5);
        for (int i = 0; i < 520; i++) History.add(context, i, "https://example.org/" + i, "");
        assertEquals(500, new org.json.JSONArray(History.waiting(context)).length());
    }

    @Test public void theSearchPageKeepsAwayFromAccountsAndMyActivity() {
        for (String no : new String[] {"https://myactivity.google.com/", "https://accounts.google.com/", "http://example.org/", "file:///sdcard/a", "javascript:alert(1)", "https://web.whatsapp.com/"})
            assertFalse(no, SearchActivity.allowed(android.net.Uri.parse(no)));
        assertTrue(SearchActivity.allowed(android.net.Uri.parse("https://www.ovirascience.com/")));
        assertEquals("https://www.google.com/maps/dir/?api=1&destination=Sector%2062%2C%20Noida%26x%3D1", SearchActivity.directions("Sector 62, Noida&x=1"));
    }
}
