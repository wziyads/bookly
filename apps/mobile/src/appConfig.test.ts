/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const root = join(__dirname, '..');
const read = (f: string) => JSON.parse(readFileSync(join(root, f), 'utf8'));
/** The permission texts are the iPhone's (Info.plist keys); under "ios" Expo keeps them out of Android's files. */
const iosTexts = (lang: 'ar' | 'en') => read(`locales/${lang}.json`).ios;

test('the photo-library permission is explained in Arabic and English; no camera or microphone is requested', () => {
  const expo = read('app.json').expo;
  const picker = expo.plugins.find((p: unknown) => Array.isArray(p) && p[0] === 'expo-image-picker')[1];
  expect(picker.cameraPermission).toBe(false);
  expect(picker.microphonePermission).toBe(false);
  expect(expo.locales).toEqual({ ar: './locales/ar.json', en: './locales/en.json' });
  expect(iosTexts('ar').NSPhotoLibraryUsageDescription).toMatch(/صور/);
  expect(iosTexts('en').NSPhotoLibraryUsageDescription).toMatch(/photos/);
});

test('each permission says everything it is for, and the same thing in app.json as in English', () => {
  const expo = read('app.json').expo;
  const options = (name: string) => expo.plugins.find((p: unknown) => Array.isArray(p) && p[0] === name)[1];
  const en = iosTexts('en');
  expect(en.NSPhotoLibraryUsageDescription).toBe(options('expo-image-picker').photosPermission);
  expect(en.NSLocationWhenInUseUsageDescription).toBe(options('expo-location').locationWhenInUsePermission);
  // Photos are for a customer's pet too, not only for a business.
  expect(en.NSPhotoLibraryUsageDescription).toMatch(/pet/);
  expect(iosTexts('ar').NSPhotoLibraryUsageDescription).toMatch(/حيوانك/);
  // The location is for an owner setting their business's place too, not only for a home visit.
  expect(en.NSLocationWhenInUseUsageDescription).toMatch(/your own business/);
  expect(iosTexts('ar').NSLocationWhenInUseUsageDescription).toMatch(/موقع منشأتك/);
  // The app never asks for the exact-location upgrade; the plugin would add a text for it in English only.
  expect(options('expo-location').locationFullAccuracyPermission).toBe(false);
});

test("the locale files hold only the iPhone's texts: Android's build refuses translations it has no default for", () => {
  for (const lang of ['ar', 'en']) expect(Object.keys(read(`locales/${lang}.json`))).toEqual(['ios']);
});

test('Android: no permission the app does not use, and the stored sign-in stays out of phone backups', () => {
  const android = read('app.json').expo.android;
  expect(android.blockedPermissions).toEqual(expect.arrayContaining([
    'android.permission.SYSTEM_ALERT_WINDOW', 'android.permission.READ_EXTERNAL_STORAGE', 'android.permission.WRITE_EXTERNAL_STORAGE',
  ]));
  expect(android.allowBackup).toBe(false);
});
