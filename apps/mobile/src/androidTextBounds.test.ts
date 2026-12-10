/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// A plain Node file that Expo loads while it writes the Android project, so it is required here rather than imported.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { setTextBounds } = require('../plugins/withAndroidTextBounds') as { setTextBounds: (xml: StylesXml) => StylesXml };

type Item = { $: { name: string; 'tools:targetApi'?: string }; _: string };
type Style = { $: { name: string; parent?: string }; item?: Item[] };
type StylesXml = { resources: { $?: Record<string, string>; style: Style[] } };

/** The theme as Expo's Android template writes it. */
const generated = (): StylesXml => ({
  resources: {
    $: { 'xmlns:tools': 'http://schemas.android.com/tools' },
    style: [
      {
        $: { name: 'AppTheme', parent: 'Theme.AppCompat.DayNight.NoActionBar' },
        item: [{ $: { name: 'colorPrimary' }, _: '@color/colorPrimary' }],
      },
    ],
  },
});
const style = (xml: StylesXml, name: string) => xml.resources.style.find((s) => s.$.name === name);
const item = (s: Style | undefined, name: string) => s?.item?.find((i) => i.$.name === name);

test('Android 15+ lays text out at the width React Native measured, so a label sized to its text keeps its last letters', () => {
  // Phones on Android 15 and later size text by the ink of its letters; React Native measures by their spacing. A final
  // Arabic letter whose tail reaches past its spacing ("ذكر", "حيوان آخر") then moved to a hidden second line in large text.
  const xml = setTextBounds(generated());
  const text = style(xml, 'BooklyTextView');
  expect(text?.$.parent).toBe('Widget.AppCompat.TextView');
  expect(item(text, 'android:useBoundsForWidth')).toEqual({ $: { name: 'android:useBoundsForWidth', 'tools:targetApi': '35' }, _: 'false' });
  expect(item(style(xml, 'AppTheme'), 'android:textViewStyle')?._).toBe('@style/BooklyTextView');
});

test('the theme otherwise stays as it was, and running it twice changes nothing more', () => {
  const once = setTextBounds(generated());
  const theme = style(once, 'AppTheme');
  expect(theme?.$.parent).toBe('Theme.AppCompat.DayNight.NoActionBar');
  expect(item(theme, 'colorPrimary')?._).toBe('@color/colorPrimary');
  expect(setTextBounds(JSON.parse(JSON.stringify(once)))).toEqual(once);
});

test('app.json uses it', () => {
  const plugins: unknown[] = JSON.parse(readFileSync(join(__dirname, '..', 'app.json'), 'utf8')).expo.plugins;
  expect(plugins).toContain('./plugins/withAndroidTextBounds');
});
