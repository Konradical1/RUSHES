// iOS's own controls (alerts, action sheets, the photo picker's buttons) in the logo's orange instead of system blue:
// an AccentColor colour set in the app's asset catalog, named as the app's global accent colour, which iOS uses as the
// default tint. Screens that set their own tint (the tab bar) keep it.
const fs = require('fs');
const path = require('path');
const { withDangerousMod, withXcodeProject } = require('expo/config-plugins');

const NAME = 'AccentColor';

module.exports = function withAccentColor(config, { color }) {
  const [r, g, b] = [1, 3, 5].map((i) => (parseInt(color.slice(i, i + 2), 16) / 255).toFixed(3)); // '#FF6A13' -> '1.000', '0.416', '0.075'

  config = withDangerousMod(config, ['ios', (c) => {
    const dir = path.join(c.modRequest.platformProjectRoot, c.modRequest.projectName, 'Images.xcassets', `${NAME}.colorset`);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'Contents.json'), JSON.stringify({
      colors: [{ idiom: 'universal', color: { 'color-space': 'srgb', components: { red: r, green: g, blue: b, alpha: '1.000' } } }],
      info: { author: 'xcode', version: 1 },
    }, null, 2));
    return c;
  }]);

  return withXcodeProject(config, (c) => {
    c.modResults.updateBuildProperty('ASSETCATALOG_COMPILER_GLOBAL_ACCENT_COLOR_NAME', NAME, null, c.modRequest.projectName);
    return c;
  });
};
