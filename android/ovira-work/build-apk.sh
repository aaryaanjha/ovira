#!/usr/bin/env bash
# Builds a signed APK without Android Studio or Gradle, from public downloads only.
# Needs: Java 17+, and the Debian/Ubuntu packages aapt, zipalign and apksigner.
# TEST_BUILD=wifi makes a version anyone can install by opening the file. It asks for the address of the
# computer that runs the test copy (npm run test:copy -- 3000 wifi) and tries calls without the full lock.
# TEST_BUILD=calls is the same without SMS, call-recorder files, accessibility and the lock. Google Play Protect
# blocks apps installed from a file that ask to read SMS or for accessibility, so this one tries calls with it on.
# TEST_BUILD=1 makes the version for trying things out on a tablet or phone: it talks to the test copy of
# the site on the computer at the other end of the USB cable (npm run test:copy, adb reverse tcp:3000 tcp:3000),
# leaves USB debugging on, and its lock can be removed with
#   adb shell dpm remove-active-admin com.ovirascience.work/.AdminReceiver
# Never give that version to staff, and sign it with another key than the real app.
# LITE=1 makes the real app (live site, real key) without those permissions, so it installs from a download
# on any phone or tablet. Calls and SMS from the SIM need the full app on a locked company phone.
#   KEYSTORE_PATH=... KEYSTORE_PASSWORD=... [KEYSTORE_ALIAS=ovira-work] [APP_VERSION_CODE=1] ./build-apk.sh out.apk
set -euo pipefail
out=$(realpath -m "${1:?Give the APK file to write}")
here=$(cd "$(dirname "$0")" && pwd)
main="$here/app/src/main"
tools="${ANDROID_TOOLS:-$HOME/.cache/ovira-android}"
code="${APP_VERSION_CODE:-1}"
mkdir -p "$tools"
fetch() { [ -s "$tools/$1" ] || { curl -fsSL --retry 3 -o "$tools/$1.part" "$2" && mv "$tools/$1.part" "$tools/$1"; }; }
fetch android-all-14.jar https://repo1.maven.org/maven2/org/robolectric/android-all/14-robolectric-10818077/android-all-14-robolectric-10818077.jar
fetch r8.jar https://storage.googleapis.com/r8-releases/raw/8.5.35/r8.jar
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
name="1.$code"
if [ -n "${TEST_BUILD:-}" ]; then
  name="$name-test"
  cp -r "$main" "$work/main"
  main="$work/main"
  cp -r "$here/app/src/testing/java" "$main/"
  sed -i 's#android:usesCleartextTraffic="false"#android:usesCleartextTraffic="true"#' "$main/AndroidManifest.xml"
  [ "$TEST_BUILD" != 1 ] || sed -i 's#android:testOnly="false"#android:testOnly="true"#' "$main/AndroidManifest.xml"
fi
# Google Play Protect blocks apps installed from a file that ask to read SMS or for accessibility.
# This takes those out (and with them SMS, call-recorder files and the lock).
if [ -n "${LITE:-}" ] || [ "${TEST_BUILD:-}" = calls ]; then
  [ -n "${TEST_BUILD:-}" ] || { cp -r "$main" "$work/main"; main="$work/main"; }
  name="$name-$([ -n "${LITE:-}" ] && echo lite || echo calls)"
  python3 - "$main/AndroidManifest.xml" <<'PYTHON'
import sys
import xml.etree.ElementTree as ET
A = "{http://schemas.android.com/apk/res/android}"
ET.register_namespace("android", A[1:-1])
gone = {"android.permission." + p for p in ("SEND_SMS", "RECEIVE_SMS", "READ_SMS", "MANAGE_EXTERNAL_STORAGE", "CAPTURE_AUDIO_OUTPUT")}
gone |= {".CallAudioAccess", ".QuickReplyService", ".SmsReceiver", ".MmsReceiver", ".SmsSentReceiver", ".AdminReceiver", ".SetupActivity"}
tree = ET.parse(sys.argv[1])
for parent in list(tree.iter()):
    for child in list(parent):
        sends = child.tag == "intent-filter" and any(a.get(A + "name") == "android.intent.action.SENDTO" for a in child.iter("action"))
        if child.get(A + "name") in gone or sends:
            parent.remove(child)
tree.write(sys.argv[1], encoding="utf-8", xml_declaration=True)
PYTHON
fi
mkdir -p "$work/gen" "$work/classes" "$work/dex"
# Gradle adds the package, version and SDK levels from build.gradle; here they go in by hand.
sed "s#<manifest #<manifest package=\"com.ovirascience.work\" #" "$main/AndroidManifest.xml" > "$work/AndroidManifest.xml"
aapt package -f -m -J "$work/gen" -M "$work/AndroidManifest.xml" -S "$main/res" -A "$main/assets" -I "$tools/android-all-14.jar" \
  --min-sdk-version 29 --target-sdk-version 34 --version-code "$code" --version-name "$name" -F "$work/app.apk"
javac -nowarn -Xlint:-options -source 17 -target 17 -encoding UTF-8 -classpath "$tools/android-all-14.jar" -d "$work/classes" \
  $(find "$main/java" "$work/gen" -name '*.java')
java -cp "$tools/r8.jar" com.android.tools.r8.D8 --release --min-api 29 --lib "$tools/android-all-14.jar" --output "$work/dex" $(find "$work/classes" -name '*.class')
(cd "$work/dex" && zip -q "$work/app.apk" classes.dex)
zipalign -f 4 "$work/app.apk" "$work/aligned.apk"
apksigner sign --ks "${KEYSTORE_PATH:?}" --ks-pass env:KEYSTORE_PASSWORD --ks-key-alias "${KEYSTORE_ALIAS:-ovira-work}" --out "$out" "$work/aligned.apk"
apksigner verify --min-sdk-version 29 "$out"
echo "Wrote $out"
