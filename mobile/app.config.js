// app.json as code, so the Google URL scheme can come from mobile/.env (Expo loads .env before it reads this).
// With no Google iOS client id the plugin is left out, and the iPhone app hides the Google button. Android needs no
// plugin for Google sign-in: Google matches the app by its package and signing key, with the web client id from .env.
const googleIos = process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID;
// Firebase's file for Android push (FCM). Kept out of git: a checkout without it builds an Android app with no push.
const googleServices = require('fs').existsSync(`${__dirname}/google-services.json`);
// The background upload spike (plugins/with-photos-upload.js): only a build prebuilt with RUSHES_BG_SYNC=1 gets the
// PhotoKit extension and the App Group, which need their own App ID and the group on the Apple team first.
const bgSync = process.env.RUSHES_BG_SYNC === '1';
// The on-phone reel maker (words only, your phone): the prebuild links the LocalReel package and compiles
// native/LocalReelModule.swift, so all three ways can be picked. A prebuild with RUSHES_LOCALREEL=0 leaves it out
// (no node or ffmpeg at hand, say): src/lib/localreel.ts then finds no module and only "our server" can be chosen.
const localReel = process.env.RUSHES_LOCALREEL !== '0';
// A release build without the server settings, or on Android the Google web client id (there the only way in), would
// ship a sign-in page with nothing to sign in to: stop it instead. Xcode sets CONFIGURATION for the build phases that
// read this file (expo-constants' app.config, the JS bundle); Gradle's release bundle runs `expo export:embed`, which
// loads .env in production mode and so sets NODE_ENV. A debug prebuild or Metro loads it in development mode and still
// works. The iPhone always has Apple sign-in, so an Xcode build (CONFIGURATION set) needs no Google id.
const required = [
  'EXPO_PUBLIC_SUPABASE_URL',
  'EXPO_PUBLIC_SUPABASE_ANON_KEY',
  ...(process.env.CONFIGURATION ? [] : ['EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID']),
];
const missing = required.filter((k) => !process.env[k]);
if ((process.env.CONFIGURATION === 'Release' || process.env.NODE_ENV === 'production') && missing.length) {
  throw new Error(`Release build without ${missing.join(', ')}: add them to mobile/.env`);
}

// Apple's required reasons for the APIs React Native and Expo modules touch (privacy manifest).
const api = (type, ...reasons) => ({ NSPrivacyAccessedAPIType: `NSPrivacyAccessedAPICategory${type}`, NSPrivacyAccessedAPITypeReasons: reasons });

module.exports = {
  expo: {
    name: 'RUSHES',
    slug: 'rushes',
    version: '1.1.0',
    orientation: 'portrait',
    // The logo on cream; iOS also gets a dark one (ink ground, cream wink).
    icon: './assets/images/icon.png',
    scheme: 'rushes',
    userInterfaceStyle: 'automatic',
    ios: {
      // RUSHES_BUNDLE_ID: a test build under its own id installs beside the real app on the shared simulator.
      bundleIdentifier: process.env.RUSHES_BUNDLE_ID || 'com.konradfischer.rushes',
      appleTeamId: 'QH96BJ4G7W', // Kyle Fischer's team, where the App ID and Sign in with Apple live
      // App Store Connect refuses a build number it has seen: set a new one for every upload.
      buildNumber: process.env.RUSHES_BUILD ?? '1',
      supportsTablet: false,
      usesAppleSignIn: true,
      icon: { light: './assets/images/icon.png', dark: './assets/images/icon-dark.png' },
      infoPlist: { ITSAppUsesNonExemptEncryption: false },
      privacyManifests: {
        NSPrivacyAccessedAPITypes: [
          // 1C8F.1: the photos module reads the App Group the upload extension shares (bgSync builds only).
          api('UserDefaults', 'CA92.1', ...(bgSync ? ['1C8F.1'] : [])),
          api('FileTimestamp', 'C617.1'),
          api('SystemBootTime', '35F9.1'),
          api('DiskSpace', 'E174.1'),
        ],
      },
    },
    android: {
      package: 'com.konradfischer.rushes',
      // Google Play refuses a version code it has seen: the same number as the iPhone build.
      versionCode: Number(process.env.RUSHES_BUILD ?? 1),
      predictiveBackGestureEnabled: false,
      // Android 11 and older; 12 on, plugins/with-android-settings.js's rules keep it out of backups and transfers too.
      allowBackup: false,
      // The logo on the iOS icon's own cream (icon.png), so the two icons match; monochrome for themed icons.
      adaptiveIcon: {
        foregroundImage: './assets/images/adaptive-icon.png',
        monochromeImage: './assets/images/adaptive-icon-monochrome.png',
        backgroundColor: '#F6EFE4',
      },
      // Photos come from the camera and the system photo picker, which needs no permission: no reading the gallery.
      // The modules still ask for theirs (expo-media-library: the gallery and storage), so those are taken out again;
      // SYSTEM_ALERT_WINDOW comes with the template. Saving to the gallery needs none from Android 11 on; Android 10 and
      // older would need WRITE_EXTERNAL_STORAGE, which reads the whole gallery there too, so saving fails on those.
      // The modules also bring, and these stay: MODIFY_AUDIO_SETTINGS (expo-audio, recording a clip's sound),
      // ACCESS_NETWORK_STATE, WAKE_LOCK, c2dm RECEIVE (FCM) and RECEIVE_BOOT_COMPLETED (expo-notifications puts the 9 am
      // and 9 pm reminders back after a restart). Out too: the launcher badge ones (ShortcutBadger: the app never sets a
      // badge) and the Play install referrer (expo-application: never asked).
      permissions: ['CAMERA', 'RECORD_AUDIO', 'POST_NOTIFICATIONS', 'INTERNET', 'VIBRATE'],
      blockedPermissions: [
        'android.permission.READ_MEDIA_IMAGES',
        'android.permission.READ_MEDIA_VIDEO',
        'android.permission.READ_MEDIA_AUDIO',
        'android.permission.READ_MEDIA_VISUAL_USER_SELECTED',
        'android.permission.READ_EXTERNAL_STORAGE',
        'android.permission.WRITE_EXTERNAL_STORAGE',
        'android.permission.SYSTEM_ALERT_WINDOW',
        'com.google.android.finsky.permission.BIND_GET_INSTALL_REFERRER_SERVICE',
        'android.permission.READ_APP_BADGE',
        'com.android.launcher.permission.INSTALL_SHORTCUT',
        'com.android.launcher.permission.READ_SETTINGS',
        'com.android.launcher.permission.UNINSTALL_SHORTCUT',
        'com.android.launcher.permission.WRITE_SETTINGS',
        'com.anddoes.launcher.permission.UPDATE_COUNT',
        'com.htc.launcher.permission.READ_SETTINGS',
        'com.htc.launcher.permission.UPDATE_SHORTCUT',
        'com.huawei.android.launcher.permission.CHANGE_BADGE',
        'com.huawei.android.launcher.permission.READ_SETTINGS',
        'com.huawei.android.launcher.permission.WRITE_SETTINGS',
        'com.majeur.launcher.permission.UPDATE_BADGE',
        'com.oppo.launcher.permission.READ_SETTINGS',
        'com.oppo.launcher.permission.WRITE_SETTINGS',
        'com.sec.android.provider.badge.permission.READ',
        'com.sec.android.provider.badge.permission.WRITE',
        'com.sonyericsson.home.permission.BROADCAST_BADGE',
        'com.sonymobile.home.permission.PROVIDER_INSERT_BADGE',
        'me.everything.badger.permission.BADGE_COUNT_READ',
        'me.everything.badger.permission.BADGE_COUNT_WRITE',
      ],
      ...(googleServices ? { googleServicesFile: './google-services.json' } : {}),
    },
    plugins: [
      'expo-router',
      [
        'expo-splash-screen',
        {
          // The logo, 124 pt wide, on the theme's ground: the launch animation starts as this picture (SPLASH in brand.tsx).
          backgroundColor: '#FAF8F5',
          image: './assets/images/splash.png',
          imageWidth: 124,
          dark: { backgroundColor: '#14110F', image: './assets/images/splash-dark.png' },
        },
      ],
      [
        'expo-camera',
        {
          cameraPermission: 'RUSHES uses the camera to take photos and clips for your day, and your profile picture.',
          microphonePermission: 'RUSHES uses the microphone to record sound with your clips.',
          // Read only by expo-camera's source build, so Android builds it from source (package.json expo.autolinking):
          // the prebuilt one brings ML Kit's barcode and document scanners whatever this says.
          barcodeScannerEnabled: false,
        },
      ],
      [
        'expo-audio',
        {
          microphonePermission: 'RUSHES uses the microphone to record sound with your clips.',
          enableBackgroundPlayback: false,
        },
      ],
      [
        'expo-media-library',
        {
          photosPermission:
            "RUSHES looks through this week's photos and videos to pick the best for your reel and the day's three. After you agree, small previews go to AI to help pick, and the ones picked or entered go to our server and AI services.",
          savePhotosPermission: 'RUSHES saves what you film in the app, your saved replays and reels, to your Photos.',
        },
      ],
      [
        'expo-notifications',
        {
          // Pushes from supabase/functions/push (APNs): a friend's nudge, and a reel made while the app was away.
          enableRemoteNotifications: true,
          // Android's status bar draws its icon in one colour from the shape alone: the logo in white, tinted orange.
          icon: './assets/images/notification-icon.png',
          color: '#FF6A13',
        },
      ],
      'expo-asset',
      'expo-apple-authentication',
      // The reversed client id: 123-abc.apps.googleusercontent.com -> com.googleusercontent.apps.123-abc
      ...(googleIos
        ? [['@react-native-google-signin/google-signin', { iosUrlScheme: googleIos.split('.').reverse().join('.') }]]
        : []),
      ...(bgSync ? [['./plugins/with-photos-upload', { uploadBase: process.env.RUSHES_UPLOAD_BASE }]] : []),
      // iOS's alerts, sheets and pickers in the logo's orange, not system blue: theme.ts light accentText (#FF6A13 is
      // under 3:1 on a light alert) and dark accent. Android's alert buttons, switches and cursor too, not teal.
      ['./plugins/with-accent-color', { color: '#B8430A', dark: '#FF6A13' }],
      // Android release builds signed with the Play upload key from outside the repo (~/.rushes-android).
      './plugins/with-android-signing',
      // Portrait on big screens, no backups, no document scanner (the plugin says why).
      './plugins/with-android-settings',
      // The LocalReel package and the store engine root.
      ...(localReel ? ['./plugins/with-local-reel'] : []),
    ],
    experiments: {
      typedRoutes: true,
      reactCompiler: true,
      // native/: Swift compiled into the app target; LocalReelModule.swift is the LocalReel module (src/lib/localreel.ts).
      ...(localReel ? { inlineModules: { watchedDirectories: ['native'] } } : {}),
    },
  },
};
