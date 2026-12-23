# Ovira Work, the care team's app

## Which version for which device

| Device | What to use | Can Ovira lock it? |
| --- | --- | --- |
| Company Android phone | The Android app (`ovira-work.apk`) | Yes, fully |
| Company Android tablet | The same Android app. Calls ring the person's work phone | Yes, fully |
| iPhone or iPad | `ovirascience.com/work`, added to the Home Screen | No |
| Personal Android phone or tablet | `ovirascience.com/work`, installed from Chrome | No |
| Computer | `ovirascience.com/work` | No |

Do not put the Android app on a personal phone: it clears the phone's whole call history and rejects
private calls. The browser version (`app/work/` in the website) shows the same screens from the same
file, `assets/app.html`.

On every device the owner has to approve it in **Staff phones** first, and clients appear by name only.

**In the browser:**

1. Open `ovirascience.com/work`. iPhone and iPad: in Safari, press Share, then **Add to Home Screen**.
   Android: in Chrome, open the menu and press **Add to Home screen** or **Install app**.
2. Open Ovira Work from the new icon and sign in. Do this only after step 1, because the icon counts as
   its own device on an iPhone or iPad.
3. The owner approves the device in **Staff phones**. Sign in again. It asks for the password every 12 hours.

**What the browser version cannot do:** lock the device, stop screenshots, clear the call history (it
shows the Ovira number, not the client's), block other calls, or alert about a new client while it is closed.

# The Android app

The only app on a company phone or tablet. Staff call, WhatsApp, SMS and email clients through it, and see a
client's name but never the number or email address. The server side is `lib/staff-app.mjs`,
`lib/client-messages.mjs`, `lib/recordings.mjs` and `app/api/staff/`; the owner's page is
**Staff phones** in the admin panel.

## How a call works

1. The person presses **Call**. The server asks Exotel to ring this phone from an Ovira number.
2. The phone picks up by itself, and Exotel connects the client. Both sides see only the Ovira number.
3. The app clears the phone's call history after every call. Only Ovira and office numbers can ring
   the phone; everyone else is rejected. The keypad dials emergency numbers only.

After an emergency call the phone accepts calls from any number for one hour, because the emergency
services may ring back.

## Set up a phone or tablet

The phone needs Android 10 or newer, a SIM with data (a tablet can use Wi-Fi alone), and no Google account yet (a new or freshly
reset phone). Connect to the office Wi-Fi before step 3, because settings are locked afterwards.

1. In **Staff**, give the person an account with the Care executive role, and enter this phone's SIM number
   as the work phone.
2. Turn on USB debugging, connect the phone to a computer and run:

   ```
   adb install ovira-work.apk
   adb shell dpm set-device-owner com.ovirascience.work/.AdminReceiver
   ```

3. Open the app. If it asks, set it as the phone app. From now on the phone is locked.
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

## Unlock or give back

**Staff phones → Unlock** lifts the lock until you press **Lock**. **Give back** removes the app's
control for good. Both need the phone to be online. A phone that is offline and locked can only be
recovered with a reset from its recovery menu.

## Check on a real phone before giving any to staff

- A client call: the phone picks up, both sides hear each other, and the call history stays empty.
- A call from a private number is rejected; a client calling the Ovira number back rings by name.
- **112 from the app, from the lock screen and from the power menu.** Ask the operator to end a test
  call politely, or use the phone maker's test method.
- Home, back, recents, notifications and the power button do not lead out of the app.
- The phone restarts into the app, also after its battery ran out.

## Build

`KEYSTORE_PATH=… KEYSTORE_PASSWORD=… ./build-apk.sh ovira-work.apk` builds a signed APK with public
tools only. The Gradle project builds the same app in Android Studio. Always sign with the same key:
a phone refuses an update signed with another one. Raise `APP_VERSION_CODE` for each release.
