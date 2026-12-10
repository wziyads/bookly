/**
 * Android 15 and later lay a TextView's text out by the ink of its letters (useBoundsForWidth, on by default for apps that
 * target Android 15+), while React Native sizes each Text by the letters' spacing. When a letter's ink reaches past its
 * spacing, as the tail of a final Arabic "ر" does, a label sized to its own text no longer fit where it was drawn, and its
 * last word or letter moved to a hidden second line: in large text "ذكر" showed "ذك" and "حيوان آخر" showed "حيوان".
 * Every TextView here lays out by spacing again, the same way React Native measured it; older Android ignores the setting.
 */
const { AndroidConfig, withAndroidStyles } = require('expo/config-plugins');

const { assignStylesValue, getAppThemeGroup } = AndroidConfig.Styles;

/** The theme's default text style, AppCompat's own with the one change. */
const TEXT_STYLE = { name: 'BooklyTextView', parent: 'Widget.AppCompat.TextView' };

function setTextBounds(xml) {
  const withStyle = assignStylesValue(xml, { add: true, name: 'android:useBoundsForWidth', value: 'false', targetApi: '35', parent: TEXT_STYLE });
  return assignStylesValue(withStyle, { add: true, name: 'android:textViewStyle', value: `@style/${TEXT_STYLE.name}`, parent: getAppThemeGroup() });
}

const withAndroidTextBounds = (config) =>
  withAndroidStyles(config, (modConfig) => {
    modConfig.modResults = setTextBounds(modConfig.modResults);
    return modConfig;
  });

module.exports = withAndroidTextBounds;
module.exports.setTextBounds = setTextBounds;
