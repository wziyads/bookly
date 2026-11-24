import AsyncStorage from '@react-native-async-storage/async-storage';
import { reloadAppAsync } from 'expo';
import { I18nManager, Platform, Settings } from 'react-native';

import { ar } from './ar';
import { en } from './en';
import { initI18n, setLanguage } from './index';

const keys = (o: object, p = ''): string[] =>
  Object.entries(o).flatMap(([k, v]) => (typeof v === 'object' ? keys(v, `${p}${k}.`) : [`${p}${k}`]));

// What the device reports as the current direction.
let deviceIsRTL = false;
Object.defineProperty(I18nManager, 'isRTL', { configurable: true, get: () => deviceIsRTL });

beforeEach(async () => {
  await AsyncStorage.clear();
  deviceIsRTL = true; // matches Arabic, so nothing reloads unless a test changes it
  jest.mocked(reloadAppAsync).mockClear();
});

test('ar and en have the same keys', () => expect(keys(ar).sort()).toEqual(keys(en).sort()));
test('no empty strings', () => {
  for (const d of [ar, en]) expect(JSON.stringify(d)).not.toMatch(/:""/);
});
test('default language is Arabic', async () => expect(await initI18n()).toBe('ar'));
test('the choice is remembered', async () => {
  await setLanguage('en');
  expect(await initI18n()).toBe('en');
});

test('a direction mismatch on first start reloads once and records it', async () => {
  deviceIsRTL = false;
  expect(await initI18n()).toBe('ar');
  expect(reloadAppAsync).toHaveBeenCalledTimes(1);
  expect(await AsyncStorage.getItem('rtl-reload-for')).toBe('ar');
});

test('a mismatch that survives the reload does not reload again', async () => {
  deviceIsRTL = false;
  await AsyncStorage.setItem('rtl-reload-for', 'ar');
  expect(await initI18n()).toBe('ar');
  expect(reloadAppAsync).not.toHaveBeenCalled();
});

test('a matching direction clears the flag so a later switch can reload', async () => {
  await AsyncStorage.setItem('rtl-reload-for', 'ar');
  await initI18n();
  expect(await AsyncStorage.getItem('rtl-reload-for')).toBeNull();
});

test('switching from Arabic to English reloads once', async () => {
  await setLanguage('en');
  expect(reloadAppAsync).toHaveBeenCalledTimes(1);
});

describe("iOS's own controls follow the app's language", () => {
  // What iOS reads at launch as the app's language (switches, a text field's clear button, system alerts).
  let appleLanguages: unknown;
  beforeEach(() => {
    appleLanguages = undefined;
    jest.spyOn(Settings, 'get').mockImplementation((key: string) => (key === 'AppleLanguages' ? appleLanguages : undefined));
    jest.spyOn(Settings, 'set').mockImplementation((values: object) => {
      appleLanguages = (values as { AppleLanguages?: unknown }).AppleLanguages;
    });
  });
  afterEach(() => jest.restoreAllMocks());

  test('starting in Arabic and switching to English save the language for iOS', async () => {
    await initI18n();
    expect(Settings.set).toHaveBeenLastCalledWith({ AppleLanguages: ['ar'] });
    await setLanguage('en');
    expect(Settings.set).toHaveBeenLastCalledWith({ AppleLanguages: ['en'] });
  });

  test('a language iOS already has is not written again', async () => {
    appleLanguages = ['ar'];
    await initI18n();
    expect(Settings.set).not.toHaveBeenCalled();
  });

  test('Android is left alone', async () => {
    const os = Platform.OS;
    Object.defineProperty(Platform, 'OS', { configurable: true, get: () => 'android' });
    try {
      await initI18n();
      expect(Settings.set).not.toHaveBeenCalled();
    } finally {
      Object.defineProperty(Platform, 'OS', { configurable: true, get: () => os });
    }
  });
});
