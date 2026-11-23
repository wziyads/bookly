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
