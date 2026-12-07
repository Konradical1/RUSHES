// The background upload spike's config plugin, applied only when prebuild runs with RUSHES_BG_SYNC=1 (app.config.js):
// adds the PhotoKit background upload extension (target PhotosUpload, an ExtensionKit extension, iOS 27+, from
// extensions/PhotosUpload) to the Xcode project `expo prebuild` makes, and one App Group to the app and the extension so
// they share the slots, the ledger and the log. The group's name goes into both Info.plists as RushesSyncGroup, which is
// also how the app's module knows the build has the extension. Signing it needs, on the Apple team: the App Group
// group.<bundle id>, App Groups on the app's App ID, and an App ID <bundle id>.PhotosUpload with the same group.
// uploadBase: the start of every slot URL (the bucket's S3 endpoint), which iOS checks the uploads against.
// ponytail: hand-rolled with the `xcode` library Expo already ships; @bacons/apple-targets does this for ExtensionKit
// app intents, but has no photos type and is not installed.
const fs = require('fs');
const path = require('path');
const plist = require('@expo/plist').default;
const { withDangerousMod, withEntitlementsPlist, withInfoPlist, withXcodeProject } = require('expo/config-plugins');

const NAME = 'PhotosUpload';
const SWIFT = ['Eligible.swift', 'PhotosUpload.swift'];

module.exports = function withPhotosUpload(config, { uploadBase }) {
  if (!/^https:\/\/[^/]+$/.test(uploadBase ?? '')) {
    throw new Error('RUSHES_BG_SYNC=1 needs RUSHES_UPLOAD_BASE, the bucket endpoint: https://<account>.r2.cloudflarestorage.com');
  }
  const bundleId = `${config.ios.bundleIdentifier}.${NAME}`;
  const group = `group.${config.ios.bundleIdentifier}`;

  config = withEntitlementsPlist(config, (c) => {
    c.modResults['com.apple.security.application-groups'] = [group];
    return c;
  });
  config = withInfoPlist(config, (c) => {
    c.modResults.RushesSyncGroup = group;
    return c;
  });

  config = withDangerousMod(config, ['ios', (c) => {
    const dir = path.join(c.modRequest.platformProjectRoot, NAME);
    fs.mkdirSync(dir, { recursive: true });
    for (const f of SWIFT) fs.copyFileSync(path.join(c.modRequest.projectRoot, 'extensions', NAME, f), path.join(dir, f));
    fs.writeFileSync(path.join(dir, 'Info.plist'), plist.build({
      CFBundleDevelopmentRegion: '$(DEVELOPMENT_LANGUAGE)',
      CFBundleDisplayName: 'RUSHES upload',
      CFBundleExecutable: '$(EXECUTABLE_NAME)',
      CFBundleIdentifier: '$(PRODUCT_BUNDLE_IDENTIFIER)',
      CFBundleInfoDictionaryVersion: '6.0',
      CFBundleName: '$(PRODUCT_NAME)',
      CFBundlePackageType: '$(PRODUCT_BUNDLE_PACKAGE_TYPE)',
      CFBundleShortVersionString: '$(MARKETING_VERSION)',
      CFBundleVersion: '$(CURRENT_PROJECT_VERSION)',
      EXAppExtensionAttributes: { EXExtensionPointIdentifier: 'com.apple.photos.background-upload' },
      // Apple: "The system requires this key for network access validation." Every slot URL starts with it.
      BackgroundUploadURLBase: uploadBase,
      RushesSyncGroup: group,
    }));
    fs.writeFileSync(path.join(dir, `${NAME}.entitlements`), plist.build({ 'com.apple.security.application-groups': [group] }));
    // Its own privacy manifest, as every bundle needs: App Store Connect refuses (ITMS-91053) a binary that calls a
    // required-reason API it does not declare. The extension reads and writes only the App Group's defaults (1C8F.1).
    fs.writeFileSync(path.join(dir, 'PrivacyInfo.xcprivacy'), plist.build({
      NSPrivacyAccessedAPITypes: [{ NSPrivacyAccessedAPIType: 'NSPrivacyAccessedAPICategoryUserDefaults', NSPrivacyAccessedAPITypeReasons: ['1C8F.1'] }],
      NSPrivacyCollectedDataTypes: [],
      NSPrivacyTracking: false,
      NSPrivacyTrackingDomains: [],
    }));
    return c;
  }]);

  return withXcodeProject(config, (c) => {
    const p = c.modResults;
    if (p.pbxTargetByName(NAME)) return c; // prebuild without --clean runs this again
    // addTarget only links the app to the new target when these two sections already exist (a fresh Expo project has
    // neither), so the app would build without its extension.
    p.hash.project.objects.PBXTargetDependency ??= {};
    p.hash.project.objects.PBXContainerItemProxy ??= {};
    const target = p.addTarget(NAME, 'app_extension', NAME, bundleId);

    // addTarget makes an old-style app extension (PlugIns/); this one is ExtensionKit (Extensions/), as Xcode's
    // "Generic Extension" template makes it.
    target.pbxNativeTarget.productType = '"com.apple.product-type.extensionkit-extension"';
    const product = p.pbxFileReferenceSection()[target.pbxNativeTarget.productReference];
    Object.assign(product, { explicitFileType: '"wrapper.extensionkit-extension"', path: `"${NAME}.appex"`, name: `"${NAME}.appex"` });
    const copies = p.hash.project.objects.PBXCopyFilesBuildPhase;
    for (const [key, phase] of Object.entries(copies)) {
      if (typeof phase !== 'object' || !phase.files?.some((f) => f.comment?.startsWith(NAME))) continue;
      Object.assign(phase, { name: '"Embed ExtensionKit Extensions"', dstSubfolderSpec: 16, dstPath: '"$(EXTENSIONS_FOLDER_PATH)"' });
      copies[`${key}_comment`] = 'Embed ExtensionKit Extensions';
    }

    const files = p.addPbxGroup([...SWIFT, 'Info.plist', `${NAME}.entitlements`, 'PrivacyInfo.xcprivacy'], NAME, NAME);
    p.addToPbxGroup(files.uuid, p.getFirstProject().firstProject.mainGroup);
    p.addBuildPhase(SWIFT, 'PBXSourcesBuildPhase', 'Sources', target.uuid);
    p.addBuildPhase([], 'PBXFrameworksBuildPhase', 'Frameworks', target.uuid);
    p.addBuildPhase(['PrivacyInfo.xcprivacy'], 'PBXResourcesBuildPhase', 'Resources', target.uuid);

    for (const [, conf] of Object.entries(p.pbxXCBuildConfigurationSection())) {
      if (typeof conf !== 'object' || conf.buildSettings?.PRODUCT_NAME !== `"${NAME}"`) continue;
      Object.assign(conf.buildSettings, {
        INFOPLIST_FILE: `${NAME}/Info.plist`,
        CODE_SIGN_ENTITLEMENTS: `${NAME}/${NAME}.entitlements`,
        CODE_SIGN_STYLE: 'Automatic',
        DEVELOPMENT_TEAM: config.ios.appleTeamId,
        IPHONEOS_DEPLOYMENT_TARGET: '27.0',
        SWIFT_VERSION: '6.0',
        TARGETED_DEVICE_FAMILY: '1',
        SDKROOT: 'iphoneos',
        MARKETING_VERSION: config.version,
        CURRENT_PROJECT_VERSION: config.ios.buildNumber ?? '1',
        GENERATE_INFOPLIST_FILE: 'NO',
      });
    }
    return c;
  });
};
