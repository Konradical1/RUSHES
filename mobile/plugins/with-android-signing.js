// Signs Android release builds with the Play upload key, kept outside the repo: RUSHES_ANDROID_SIGNING, or
// ~/.rushes-android/keystore.properties, with storeFile (absolute, or beside the file), storePassword, keyAlias and
// keyPassword. Gradle reads it at build time, so no password is in the project. A prebuild where the file is missing,
// or a build where one of the four is, leaves release signed with the template's debug key: fine on an emulator,
// refused by Google Play.
const os = require('os');
const path = require('path');
const fs = require('fs');
const { withAppBuildGradle } = require('expo/config-plugins');

module.exports = function withAndroidSigning(config) {
  return withAppBuildGradle(config, (c) => {
    const file = process.env.RUSHES_ANDROID_SIGNING || path.join(os.homedir(), '.rushes-android', 'keystore.properties');
    const gradle = c.modResults.contents;
    if (!fs.existsSync(file) || gradle.includes('rushesUpload')) return c;
    const upload = `
        // The Play upload key (plugins/with-android-signing.js).
        rushesUpload {
            def props = new Properties()
            def from = new File(${JSON.stringify(file)})
            if (from.exists()) from.withInputStream { props.load(it) }
            if (['storeFile', 'storePassword', 'keyAlias', 'keyPassword'].every { props[it] }) {
                def store = new File(props['storeFile'])
                storeFile store.absolute ? store : new File(from.parentFile, props['storeFile'])
                storePassword props['storePassword']
                keyAlias props['keyAlias']
                keyPassword props['keyPassword']
            }
        }`;
    // The template's release line, and its "Caution!" comment over it.
    const release = /release \{\n(?:\s*\/\/.*\n)*(\s*)signingConfig signingConfigs\.debug/;
    if (!release.test(gradle)) throw new Error('with-android-signing: no release signingConfig in app/build.gradle to replace');
    c.modResults.contents = gradle
      .replace(/signingConfigs \{/, `signingConfigs {${upload}`)
      .replace(release, 'release {\n$1// The upload key when keystore.properties has all four, else the debug key.\n$1signingConfig(signingConfigs.rushesUpload.storeFile ? signingConfigs.rushesUpload : signingConfigs.debug)');
    return c;
  });
};
