import { isolateOther } from './bidi';

const iso = (s: string) => `\u2068${s}\u2069`;

test('a piece with letters of the other direction keeps to itself', () => {
  expect(isolateOther('ريم', 'en')).toBe(iso('ريم'));
  expect(isolateOther('Noor Spa', 'ar')).toBe(iso('Noor Spa'));
  // Mixed: one letter of the other direction is enough.
  expect(isolateOther('قاعة Noor', 'ar')).toBe(iso('قاعة Noor'));
});

test('a piece in the app\'s own language, or without letters, stays as it is', () => {
  for (const s of ['Reem', '26 Jumada al-Akhirah 1448 AH', 'SAR 30', '4.8', '']) expect(isolateOther(s, 'en')).toBe(s);
  for (const s of ['ريم', '٢٦ جمادى الآخرة ١٤٤٨ هـ', '٣٠ ر.س', '\u2066+966501234567\u2069', '']) expect(isolateOther(s, 'ar')).toBe(s);
});
