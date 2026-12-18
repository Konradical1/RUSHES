// Signs Android release builds with the Play upload key, kept outside the repo: the file RUSHES_ANDROID_SIGNING names,
// else ~/.rushes-android/keystore.properties, with storeFile (absolute, or beside the file), storePassword, keyAlias and
// keyPassword. Gradle reads it at build time, so no password is in the project and a prebuild needs no key. A release
// build without all four stops with a message rather than signing with the template's debug key: that key is public,
// so an APK signed with it could be replaced by anyone's.
const { withAppBuildGradle } = require('expo/config-plugins');

module.exports = function withAndroidSigning(config) {
  return withAppBuildGradle(config, (c) => {
    const gradle = c.modResults.contents;
    if (gradle.includes('rushesUpload')) return c;
    const upload = `
        // The Play upload key (plugins/with-android-signing.js).
        rushesUpload {
            def props = new Properties()
            def from = new File(System.getenv('RUSHES_ANDROID_SIGNING') ?: "\${System.getProperty('user.home')}/.rushes-android/keystore.properties")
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
    const check = `
// A release build of the app with no upload key stops here (plugins/with-android-signing.js); debug builds need none.
gradle.taskGraph.whenReady { graph ->
    if (graph.allTasks.any { it.project == project && it.name.contains('Release') } && !android.signingConfigs.rushesUpload.storeFile) {
        throw new GradleException('Release needs the upload key: ~/.rushes-android/keystore.properties, or the file RUSHES_ANDROID_SIGNING names, with storeFile, storePassword, keyAlias and keyPassword')
    }
}
`;
    c.modResults.contents =
      gradle
        .replace(/signingConfigs \{/, `signingConfigs {${upload}`)
        .replace(release, 'release {\n$1// The upload key (the check at the end of this file).\n$1signingConfig signingConfigs.rushesUpload') + check;
    return c;
  });
};
