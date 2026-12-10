// Puts the on-phone reel maker into the app: the LocalReel Swift package (localreel/) linked to the app target, as RUSHES
// Lab links it (Xcode then embeds its resource bundles itself), and the App Store engine root copied in as a folder.
// native/LocalReelModule.swift is the Expo module over it (an inline module: app.config.js experiments.inlineModules).
// At prebuild it builds the engine's JS bundle and packs the store root with the package's own scripts, and stops when
// either is missing, so a build never ships a maker that says "no reel engine". Only the store root goes in: the dev
// root (engine-root: Splice stems, risers, leaks) is dev builds only (docs/licensing/assets.md). No llama (Package.swift
// links it only with LOCALREEL_LLAMA=1) and no key: the voice goes through our server (supabase/functions/voice).
// ponytail: hand-written pbxproj entries with the `xcode` library Expo ships, as with-photos-upload.js does.
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const { IOSConfig, withDangerousMod, withInfoPlist, withXcodeProject } = require('expo/config-plugins');

const PACKAGE = '../localreel'; // from ios/, where the .xcodeproj is
const ROOT = 'engine-root-store'; // Entry.swift appEngineRoot looks for this folder among the app's resources
const MADE = ['Sources/ReelEngineJS/Resources/engine.bundle.js', `assets-local/${ROOT}/assets/music/beds.json`];

module.exports = function withLocalReel(config) {
  config = withDangerousMod(config, ['ios', (c) => {
    const pkg = path.join(c.modRequest.projectRoot, 'localreel');
    const run = (script, env = {}) =>
      execFileSync(path.join(pkg, 'scripts', script), { stdio: 'inherit', env: { ...process.env, ...env } });
    run('build-bundle.sh');
    run('pack-engine-root.sh', { STORE: '1' });
    for (const f of MADE) {
      if (!fs.existsSync(path.join(pkg, f))) throw new Error(`with-local-reel: localreel/${f} is missing after the package's scripts`);
    }
    return c;
  }]);

  config = withInfoPlist(config, (c) => {
    // KeepAlive in LocalReelModule.swift: a make keeps going through a short app switch (BGContinuedProcessingTask, iOS 26).
    const make = `${config.ios.bundleIdentifier}.make.*`;
    const ids = c.modResults.BGTaskSchedulerPermittedIdentifiers ?? [];
    if (!ids.includes(make)) c.modResults.BGTaskSchedulerPermittedIdentifiers = [...ids, make];
    c.modResults.NSSpeechRecognitionUsageDescription ??=
      'RUSHES listens for words spoken in your clips, on this phone, so your reel can use them.';
    return c;
  });

  return withXcodeProject(config, (c) => {
    const p = c.modResults;
    const objects = p.hash.project.objects;
    // Run again on a project that has it (CocoaPods writes the path back unquoted): nothing to add.
    const linked = Object.values(objects.XCLocalSwiftPackageReference ?? {}).some((r) => String(r.relativePath).replace(/"/g, '') === PACKAGE);
    if (linked) return c;
    const app = IOSConfig.XcodeUtils.getApplicationNativeTarget({ project: p, projectName: c.modRequest.projectName });
    const project = p.getFirstProject().firstProject;
    const add = (section, comment, obj) => {
      const id = p.generateUuid();
      objects[section] ??= {};
      objects[section][id] = obj;
      objects[section][`${id}_comment`] = comment;
      return id;
    };

    // The package and its library product, linked to the app target.
    const refName = `XCLocalSwiftPackageReference "${PACKAGE}"`;
    const ref = add('XCLocalSwiftPackageReference', refName, { isa: 'XCLocalSwiftPackageReference', relativePath: `"${PACKAGE}"` });
    const product = add('XCSwiftPackageProductDependency', 'LocalReel', {
      isa: 'XCSwiftPackageProductDependency', package: ref, package_comment: refName, productName: 'LocalReel',
    });
    const lib = add('PBXBuildFile', 'LocalReel in Frameworks', { isa: 'PBXBuildFile', productRef: product, productRef_comment: 'LocalReel' });
    p.pbxFrameworksBuildPhaseObj(app.uuid).files.push({ value: lib, comment: 'LocalReel in Frameworks' });
    (project.packageReferences ??= []).push({ value: ref, comment: refName });
    (app.target.packageProductDependencies ??= []).push({ value: product, comment: 'LocalReel' });

    // The store root as a folder reference: copied whole into the app, as engine-root-store/.
    const folder = add('PBXFileReference', ROOT, {
      isa: 'PBXFileReference', lastKnownFileType: 'folder', name: `"${ROOT}"`, path: `"${PACKAGE}/assets-local/${ROOT}"`, sourceTree: '"<group>"',
    });
    objects.PBXGroup[project.mainGroup].children.push({ value: folder, comment: ROOT });
    const copy = add('PBXBuildFile', `${ROOT} in Resources`, { isa: 'PBXBuildFile', fileRef: folder, fileRef_comment: ROOT });
    p.pbxResourcesBuildPhaseObj(app.uuid).files.push({ value: copy, comment: `${ROOT} in Resources` });
    return c;
  });
};
