# Ovira Work, the care team's app

## Which version for which device

| Device | What to use | Can Ovira lock it? |
| --- | --- | --- |
| Company Android phone | The Android app (`ovira-work.apk`) | Yes, fully |
| Company Android tablet | The same Android app. Calls and SMS need a SIM in the tablet | Yes, fully |
| iPhone or iPad | `ovirascience.com/work`, added to the Home Screen | No |
| Personal Android phone or tablet | `ovirascience.com/work`, installed from Chrome | No |
| Computer | `ovirascience.com/work` | No |

Do not put the Android app on a personal phone: it clears the phone's whole call history and may
reject private calls. The browser version (`app/work/` in the website) shows the same screens from the same
file, `assets/app.html`.

On every device the owner has to approve it in **Staff phones** first, and clients appear by name only.

**In the browser:**

1. Open `ovirascience.com/work`. iPhone and iPad: in Safari, press Share, then **Add to Home Screen**.
   Android: in Chrome, open the menu and press **Add to Home screen** or **Install app**.
2. Open Ovira Work from the new icon and sign in. Do this only after step 1, because the icon counts as
   its own device on an iPhone or iPad.
3. The owner approves the device in **Staff phones**. Sign in again. It asks for the password every 12 hours.

**What the browser version cannot do:** lock the device, stop screenshots, call or SMS a
client (those work only from the locked company phone), record, block other calls, or alert about a new client while it is closed.

# The Android app

The only app on a company phone or tablet. Staff call, WhatsApp, SMS and email clients through it, and see a
client's name but never the number or email address. The server side is `lib/staff-app.mjs`,
`lib/client-messages.mjs`, `lib/recordings.mjs` and `app/api/staff/`; the owner's page is
**Staff phones** in the admin panel.

## How a call works

Calls run on the SIM in the phone. No calling company is in between. The client sees the SIM's number and can
ring it at any time.

1. The person presses **Call**. The server hands this one number to the app's own code (`DirectCalls.java`),
   which dials it. The call screen shows the name.
2. When any call comes in, the app asks the server who it is and shows the client's name, or **Unknown**.
   This also works outside a shift, day and night. Without internet, and after a restart until the phone is first unlocked,
   every caller is Unknown.
3. A missed client appears under **To do** as "Missed call". An unknown caller's number is in the
   owner's activity log, never on the phone.

The app clears the phone's call history after every call, shows no number in notices, and its keypad
dials emergency numbers only.

What the app cannot prevent: the mobile operator's bill and app list the numbers, a client can say a number
aloud, and a SIM moved to another phone shows who rings. Keep the SIM account in the company's name.

## SMS, WhatsApp and email

- **SMS** goes through the SIM. The app is the phone's SMS app, so there is no other place to read a message.
  Android's own message store stays empty. A message that arrives without internet waits in the app's private
  storage until the server has it.
- **WhatsApp** and **email** go through the server, from the executive's own WhatsApp Business number and Titan
  mailbox. The owner enters both on the person's account under **Staff**.
- Numbers and email addresses inside a message are hidden, and a message that contains one is not sent.

## Outside a shift

The person still sees their clients, remarks and dashboard, and clients can ring them. Calling and writing to a
client needs a shift. The microphone is never on outside a shift, not even for a call.

**My dashboard** shows leads received, deals closed, the person's remarks, and attendance with shift start and end.
A deal counts when the person presses **Deal closed**, or the office closes the enquiry with that reason or
"Treatment completed".

## Location

Off until the owner turns it on under **Staff phones → Location**. The person agrees once at sign-in; there is no stop
button on the phone, and only the owner's switch turns it off. Then the phone sends its place about every 5 minutes,
day and night, and a notice shows it all the time. Only the owner sees it, every look at a day is in the activity log,
and places are deleted after 30 days. After a restart it starts by itself only if Android allows location "all the
time". A locked phone gets that automatically. Because it also covers staff time off, get written consent and legal
advice before using it with real staff.

## Recording

Off until the owner turns it on under **Staff phones → Recording**. The person agrees once at sign-in and sees a red
bar while the microphone is on. During a shift the microphone stays on and cannot be paused from the phone; only the
owner's switch turns it off. The screen reminds them to tell people at a client's home that the visit is recorded.
Emergency calls and unknown callers are never recorded. Get written staff consent and legal advice before using this.

There are two ways to get a call. The app uses what the phone allows:

1. **The phone maker's own call recorder**, if this model has one. Turn on automatic call recording in the phone's
   Phone app **before** step 3 of the setup below. After each call the app sends the file to the database and
   deletes it from the phone.
   Many recorders work only while the maker's Phone app shows the call, and then the number is visible. Ovira Work
   replaces that screen, so test this on the exact model before buying more.
2. **The app's own recording.** On an ordinary phone the staff side is clear and the client may be faint unless the
   speaker is on. It needs the Ovira Work accessibility service, which reads nothing on the screen:

   ```
   adb shell settings put secure enabled_accessibility_services com.ovirascience.work/.CallAudioAccess
   ```

For way 1 also run `adb shell appops set com.ovirascience.work MANAGE_EXTERNAL_STORAGE allow`.
Shift recording takes about 90 MB per person for 8 hours.

After an emergency call the phone accepts calls from any number for one hour, because the emergency
services may ring back.

## Set up a phone or tablet

The phone needs Android 10 or newer, a SIM with data (a tablet can use Wi-Fi alone), and no Google account yet (a new or freshly
reset phone). Connect to the office Wi-Fi before step 3, because settings are locked afterwards.

1. In **Staff**, give the person an account with the Care executive role, and enter this phone's SIM number
   as the work phone.
2. Turn on USB debugging and connect the phone to a computer. On Windows, put `setup/setup-tablet.bat`,
   `ovira-work.apk` and Google's platform-tools in one folder and double-click the .bat. By hand instead:

   ```
   adb install ovira-work.apk
   adb shell dpm set-device-owner com.ovirascience.work/.AdminReceiver
   ```

3. Open the app. If it asks, set it as the phone app and as the SMS app. From now on the phone is locked.
4. In the panel, open **Staff phones** and press **Approve**. The person can now sign in.

For many phones, use the QR code method instead: tap the welcome screen of a reset phone six times
and scan a QR code with the text below. The APK has to be on a web address first. The checksum is
the SHA-256 of the signing certificate in URL-safe base64.

```json
{
  "android.app.extra.PROVISIONING_DEVICE_ADMIN_COMPONENT_NAME": "com.ovirascience.work/com.ovirascience.work.AdminReceiver",
  "android.app.extra.PROVISIONING_DEVICE_ADMIN_PACKAGE_DOWNLOAD_LOCATION": "https://…/ovira-work.apk",
  "android.app.extra.PROVISIONING_DEVICE_ADMIN_SIGNATURE_CHECKSUM": "…",
  "android.app.extra.PROVISIONING_LEAVE_ALL_SYSTEM_APPS_ENABLED": true
}
```

If another management service (MDM) owns the phone, it has to allow `com.ovirascience.work` in lock
task mode and block other apps itself. The app then keeps itself on the screen.

## What the locked device shows

One screen: a clock, a Google search bar, Ovira Profile, Attendance, Calendar, Files, My Clients, My Dashboard and
Ovira Remarks, Today's Task, Ovira Office, My Ovira and Settings (Wi-Fi and brightness), and Call, SMS, WhatsApp
and Mail along the bottom. Search opens inside the app and can reach the general web. Every page opened from it is
saved for the owner (**Search history**, 90 days) and cannot be cleared on the device. Files are the PDFs and pictures shared from **Staff phones**.

The lock keeps location on, switches Bluetooth off, blocks flight mode and keeps staff out of the settings. Volume and emergency
calls stay available.

**View screen** (owner only, off until switched on under **Recording and screen viewing**) shows a picture of
Ovira Work every few seconds. It works only on a fully locked device, during a shift, after the person has
accepted the current rules, and the device shows a red bar while it happens. Only the latest picture is kept,
and it is deleted when the view is closed.

## Unlock or give back

**Staff phones → Unlock** lifts the lock until you press **Lock**. **Give back** removes the app's
control for good. Both need the phone to be online. A phone that is offline and locked can only be
recovered with a reset from its recovery menu.

## Check on a real phone before giving any to staff

- A client call: both sides hear each other, only the name shows, and the call history stays empty.
- A client calling back rings by name, also with the screen off. Let one ring out: no notice shows a number.
- An unknown number rings as "Unknown", also after a restart before the first unlock.
- An SMS in both directions, a long one too, and one that arrives without internet.
- With recording on: both voices can be heard, the file is in the admin portal, and nothing is left on the phone.
- **112 from the app, from the lock screen and from the power menu.** Ask the operator to end a test
  call politely, or use the phone maker's test method.
- Home, back, recents, notifications and the power button do not lead out of the app.
- The phone restarts into the app, also after its battery ran out.

## Build

`KEYSTORE_PATH=… KEYSTORE_PASSWORD=… ./build-apk.sh ovira-work.apk` builds a signed APK with public
tools only. The Gradle project builds the same app in Android Studio. Always sign with the same key:
a phone refuses an update signed with another one. Raise `APP_VERSION_CODE` for each release.
