#!/usr/bin/env bash
# Builds a signed APK without Android Studio or Gradle, from public downloads only.
# Needs: Java 17+, and the Debian/Ubuntu packages aapt, zipalign and apksigner.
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
mkdir -p "$work/gen" "$work/classes" "$work/dex"
# Gradle adds the package, version and SDK levels from build.gradle; here they go in by hand.
sed "s#<manifest #<manifest package=\"com.ovirascience.work\" #" "$main/AndroidManifest.xml" > "$work/AndroidManifest.xml"
aapt package -f -m -J "$work/gen" -M "$work/AndroidManifest.xml" -S "$main/res" -A "$main/assets" -I "$tools/android-all-14.jar" \
  --min-sdk-version 29 --target-sdk-version 34 --version-code "$code" --version-name "1.$code" -F "$work/app.apk"
javac -nowarn -Xlint:-options -source 17 -target 17 -encoding UTF-8 -classpath "$tools/android-all-14.jar" -d "$work/classes" \
  $(find "$main/java" "$work/gen" -name '*.java')
java -cp "$tools/r8.jar" com.android.tools.r8.D8 --release --min-api 29 --lib "$tools/android-all-14.jar" --output "$work/dex" $(find "$work/classes" -name '*.class')
(cd "$work/dex" && zip -q "$work/app.apk" classes.dex)
zipalign -f 4 "$work/app.apk" "$work/aligned.apk"
apksigner sign --ks "${KEYSTORE_PATH:?}" --ks-pass env:KEYSTORE_PASSWORD --ks-key-alias "${KEYSTORE_ALIAS:-ovira-work}" --out "$out" "$work/aligned.apk"
apksigner verify --min-sdk-version 29 "$out"
echo "Wrote $out"
