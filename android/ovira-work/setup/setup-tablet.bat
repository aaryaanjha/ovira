@echo off
rem Turns a factory-reset tablet or phone into a locked Ovira company device.
rem Put this file, ovira-work.apk and Google's platform-tools (adb.exe) in one folder, then double-click.
rem On the device first: finish the welcome screens WITHOUT adding a Google account, join Wi-Fi,
rem tap "Build number" seven times, switch on "USB debugging", connect the cable and press Allow.
setlocal
cd /d "%~dp0"
set "ADB=adb"
if exist "%~dp0platform-tools\adb.exe" set "ADB=%~dp0platform-tools\adb.exe"
if exist "%~dp0adb.exe" set "ADB=%~dp0adb.exe"

"%ADB%" version >nul 2>&1 || (echo adb was not found. Download "SDK Platform Tools" from developer.android.com and unzip it here. & goto :fail)
if not exist ovira-work.apk (echo ovira-work.apk is not in this folder. & goto :fail)
"%ADB%" get-state >nul 2>&1 || (echo No device found. Check the cable, USB debugging and the Allow window on the device. & goto :fail)

echo Installing Ovira Work...
"%ADB%" install -r ovira-work.apk || (echo The app could not be installed. & goto :fail)

rem Everything below must happen before the lock, because the lock switches USB debugging off.
echo Preparing call recording and mobile data...
"%ADB%" shell appops set com.ovirascience.work MANAGE_EXTERNAL_STORAGE allow
"%ADB%" shell settings put secure enabled_accessibility_services com.ovirascience.work/.CallAudioAccess
"%ADB%" shell settings put secure accessibility_enabled 1
"%ADB%" shell svc data enable

echo Locking the device...
"%ADB%" shell dpm set-device-owner com.ovirascience.work/.AdminReceiver | findstr /c:"Success" >nul || (echo The device could not be locked. It must be freshly reset, with no Google or other account on it. & goto :fail)
"%ADB%" shell am start -n com.ovirascience.work/.MainActivity >nul 2>&1

echo.
echo Done. Now approve the device in the admin panel under Staff phones, then sign in on the device.
pause
exit /b 0

:fail
echo.
echo Nothing was locked.
pause
exit /b 1
