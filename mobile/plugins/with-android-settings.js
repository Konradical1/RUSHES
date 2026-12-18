// Android settings Expo's config has no key for.
// - Portrait on big screens too: an app that targets Android 16 (API 36) has screenOrientation ignored on tablets,
//   foldables' inner screens and ChromeOS, and RUSHES has no landscape layout. This property keeps it while the app
//   targets 36; Android 17 (API 37) drops it, so the app needs a layout that turns before it targets 37.
// - No backup and no copy to a new phone: Android 12 and later move the app's files to a new phone even with
//   allowBackup off. The server holds what matters, and an old sign-in copied over clashes with the new one (Supabase
//   sees its refresh token used twice); a new phone signs in again. allowBackup (app.config.js) covers Android 11 and older.
// - No scanners in expo-camera (it is built from source for that: package.json expo.autolinking), and not its line
//   asking Play services to fetch the barcode scanner after install either. The face model is bundled: it needs none.
const fs = require('fs');
const path = require('path');
const { withAndroidManifest, withDangerousMod, withGradleProperties } = require('expo/config-plugins');

const domains = ['root', 'file', 'database', 'sharedpref', 'external', 'device_root', 'device_file', 'device_database', 'device_sharedpref'];
const none = domains.map((d) => `    <exclude domain="${d}" path="." />`).join('\n');
const RULES = `<?xml version="1.0" encoding="utf-8"?>
<!-- Nothing backed up or moved to a new phone (plugins/with-android-settings.js). -->
<data-extraction-rules>
  <cloud-backup>
${none}
  </cloud-backup>
  <device-transfer>
${none}
  </device-transfer>
</data-extraction-rules>
`;

module.exports = function withAndroidSettings(config) {
  config = withAndroidManifest(config, (c) => {
    const app = c.modResults.manifest.application[0];
    app.$['android:dataExtractionRules'] = '@xml/data_extraction_rules';
    const name = 'android.window.PROPERTY_COMPAT_ALLOW_RESTRICTED_RESIZABILITY';
    app.property = (app.property ?? []).filter((p) => p.$['android:name'] !== name);
    app.property.push({ $: { 'android:name': name, 'android:value': 'true' } });
    const scanner = 'com.google.mlkit.vision.DEPENDENCIES';
    c.modResults.manifest.$['xmlns:tools'] ??= 'http://schemas.android.com/tools';
    app['meta-data'] = (app['meta-data'] ?? []).filter((m) => m.$['android:name'] !== scanner);
    app['meta-data'].push({ $: { 'android:name': scanner, 'tools:node': 'remove' } });
    return c;
  });
  config = withDangerousMod(config, [
    'android',
    (c) => {
      const dir = path.join(c.modRequest.platformProjectRoot, 'app/src/main/res/xml');
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, 'data_extraction_rules.xml'), RULES);
      return c;
    },
  ]);
  return withGradleProperties(config, (c) => {
    const key = 'expo.camera.document-scanner-enabled';
    c.modResults = c.modResults.filter((p) => p.type !== 'property' || p.key !== key);
    c.modResults.push({ type: 'property', key, value: 'false' });
    return c;
  });
};
