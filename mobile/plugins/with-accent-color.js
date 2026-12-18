// iOS's own controls (alerts, action sheets, the photo picker's buttons) in the logo's orange instead of system blue:
// an AccentColor colour set in the app's asset catalog, named as the app's global accent colour, which iOS uses as the
// default tint. Screens that set their own tint (the tab bar) keep it. `color` in light mode, `dark` in dark mode, so
// each can be dark or light enough for 4.5:1 on its alerts.
// Android: the same two as the theme's colorAccent (values and values-night), which its alerts' buttons, switches,
// the cursor and the text selection take; AppCompat's teal otherwise.
const fs = require('fs');
const path = require('path');
const { AndroidConfig, withAndroidColors, withAndroidColorsNight, withAndroidStyles, withDangerousMod, withXcodeProject } = require('expo/config-plugins');

const NAME = 'AccentColor';

// '#FF6A13' -> { red: '1.000', green: '0.416', blue: '0.075' }
const srgb = (hex) => {
  const [red, green, blue] = [1, 3, 5].map((i) => (parseInt(hex.slice(i, i + 2), 16) / 255).toFixed(3));
  return { 'color-space': 'srgb', components: { red, green, blue, alpha: '1.000' } };
};

module.exports = function withAccentColor(config, { color, dark = color }) {
  config = withDangerousMod(config, ['ios', (c) => {
    const dir = path.join(c.modRequest.platformProjectRoot, c.modRequest.projectName, 'Images.xcassets', `${NAME}.colorset`);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'Contents.json'), JSON.stringify({
      colors: [
        { idiom: 'universal', color: srgb(color) },
        { idiom: 'universal', appearances: [{ appearance: 'luminosity', value: 'dark' }], color: srgb(dark) },
      ],
      info: { author: 'xcode', version: 1 },
    }, null, 2));
    return c;
  }]);

  const colorAs = (value) => (c) => {
    c.modResults = AndroidConfig.Colors.assignColorValue(c.modResults, { name: NAME, value });
    return c;
  };
  config = withAndroidColors(config, colorAs(color));
  config = withAndroidColorsNight(config, colorAs(dark));
  config = withAndroidStyles(config, (c) => {
    c.modResults = AndroidConfig.Styles.assignStylesValue(c.modResults, {
      add: true, parent: AndroidConfig.Styles.getAppThemeGroup(), name: 'colorAccent', value: `@color/${NAME}`,
    });
    return c;
  });

  return withXcodeProject(config, (c) => {
    c.modResults.updateBuildProperty('ASSETCATALOG_COMPILER_GLOBAL_ACCENT_COLOR_NAME', NAME, null, c.modRequest.projectName);
    return c;
  });
};
