#!/usr/bin/env bash
# Opens the built app on a running Android emulator, checks that it stays open and takes a picture.
set -euo pipefail
id=io.github.mh1044.ladlelog
adb install -r Ladlelog_android*.apk
adb shell monkey -p "$id" -c android.intent.category.LAUNCHER 1
sleep 25
adb exec-out screencap -p > android.png
adb shell pidof "$id" || { adb logcat -d -t 400; exit 1; }
