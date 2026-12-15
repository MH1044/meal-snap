// Adds what Ladlelog needs to the Android project that `tauri android init` makes: the camera, for
// meal photos and barcodes, on phones and tablets with or without one. Android's own backup is
// turned off, because the diary and the publik key stay on the device.
import { readFileSync, writeFileSync } from 'node:fs';

const path = 'src-tauri/gen/android/app/src/main/AndroidManifest.xml';
let xml = readFileSync(path, 'utf8');
const add = (text, before) => {
  if (!xml.includes(before)) throw new Error(`${before} is not in ${path}`);
  xml = xml.replace(before, `${text}${before}`);
};
if (!xml.includes('android.permission.CAMERA')) {
  add('<uses-permission android:name="android.permission.CAMERA" />\n    <uses-feature android:name="android.hardware.camera" android:required="false" />\n\n    ', '<application');
}
if (!xml.includes('android:allowBackup')) xml = xml.replace('<application', '<application\n        android:allowBackup="false"');
writeFileSync(path, xml);
