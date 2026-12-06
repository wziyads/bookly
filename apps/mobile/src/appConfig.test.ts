/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const root = join(__dirname, '..');
const read = (f: string) => JSON.parse(readFileSync(join(root, f), 'utf8'));

test('the photo-library permission is explained in Arabic and English; no camera or microphone is requested', () => {
  const expo = read('app.json').expo;
  const picker = expo.plugins.find((p: unknown) => Array.isArray(p) && p[0] === 'expo-image-picker')[1];
  expect(picker.cameraPermission).toBe(false);
  expect(picker.microphonePermission).toBe(false);
  expect(expo.locales).toEqual({ ar: './locales/ar.json', en: './locales/en.json' });
  expect(read('locales/ar.json').NSPhotoLibraryUsageDescription).toMatch(/صور/);
  expect(read('locales/en.json').NSPhotoLibraryUsageDescription).toMatch(/photos/);
});

test('each permission says everything it is for, and the same thing in app.json as in English', () => {
  const expo = read('app.json').expo;
  const options = (name: string) => expo.plugins.find((p: unknown) => Array.isArray(p) && p[0] === name)[1];
  const en = read('locales/en.json');
  expect(en.NSPhotoLibraryUsageDescription).toBe(options('expo-image-picker').photosPermission);
  expect(en.NSLocationWhenInUseUsageDescription).toBe(options('expo-location').locationWhenInUsePermission);
  // Photos are for a customer's pet too, not only for a business.
  expect(en.NSPhotoLibraryUsageDescription).toMatch(/pet/);
  expect(read('locales/ar.json').NSPhotoLibraryUsageDescription).toMatch(/حيوانك/);
  // The location is for an owner setting their business's place too, not only for a home visit.
  expect(en.NSLocationWhenInUseUsageDescription).toMatch(/your own business/);
  expect(read('locales/ar.json').NSLocationWhenInUseUsageDescription).toMatch(/موقع منشأتك/);
  // The app never asks for the exact-location upgrade; the plugin would add a text for it in English only.
  expect(options('expo-location').locationFullAccuracyPermission).toBe(false);
});
