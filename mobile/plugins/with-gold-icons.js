// Keep the original RUSHES icon as the primary icon. iOS generates the alternate icon plist entries.
const fs = require('fs');
const path = require('path');
const { withDangerousMod, withXcodeProject } = require('expo/config-plugins');
const names = ['Gold', 'Midnight', 'Sunset'];
module.exports = function withGoldIcons(config) {
  config = withDangerousMod(config, ['ios', c => {
    const root = path.join(c.modRequest.platformProjectRoot, c.modRequest.projectName, 'Images.xcassets');
    for (const name of names) {
      const set = name + '.appiconset';
      fs.cpSync(path.join(__dirname, '../assets/gold', set), path.join(root, set), { recursive: true });
    }
    return c;
  }]);
  return withXcodeProject(config, c => {
    c.modResults.updateBuildProperty('ASSETCATALOG_COMPILER_ALTERNATE_APPICON_NAMES', '"' + names.join(' ') + '"', null, c.modRequest.projectName);
    return c;
  });
};
