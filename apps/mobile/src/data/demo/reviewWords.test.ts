import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { normalizeArabic } from '@/lib/arabicSearch';

import { REVIEW_WORDS, reviewTextOk } from './reviewWords';

test('the list is the one the migration seeds', () => {
  const sql = readFileSync(join(__dirname, '../../../../../supabase/migrations/0067_review_reports.sql'), 'utf8');
  const block = sql.slice(sql.indexOf('unnest(array['), sql.indexOf(']) w;'));
  const seeded = [...block.matchAll(/'([^']+)'/g)].map((m) => normalizeArabic(m[1]));
  expect(seeded.length).toBeGreaterThanOrEqual(25);
  expect([...REVIEW_WORDS].map(normalizeArabic).sort()).toEqual(seeded.sort());
});

test('every word is refused, with prefixes, diacritics, capitals and in a sentence', () => {
  for (const w of REVIEW_WORDS) {
    expect(reviewTextOk(w)).toBe(false);
    expect(reviewTextOk(`الخدمة سيئة ${w} جدا!`)).toBe(false);
    if (/[ء-ي]/.test(w)) {
      for (const pre of ['و', 'ال', 'يا', 'وال']) expect(reviewTextOk(`${pre}${w}`)).toBe(false);
      expect(reviewTextOk([...w].join('َّ'))).toBe(false);
      expect(reviewTextOk([...w].join('ـ'))).toBe(false);
      expect(reviewTextOk([...w].join('‌'))).toBe(false);
    } else {
      expect(reviewTextOk(w.toUpperCase())).toBe(false);
    }
  }
  expect(reviewTextOk('يا شرموطة')).toBe(false);
  expect(reviewTextOk('من\u06CCو\u06A9')).toBe(false); // Persian ی and ک
  for (const t of ['كس أمك', 'يا كس  امك', 'كس\nامك', 'وكس اختك يا غبي']) expect(reviewTextOk(t)).toBe(false);
});

test('a word inside another word never matches, and ordinary salon, vet and hall words pass', () => {
  for (const t of ['الدخول سهل', 'ساحة العرصات واسعة', 'Scunthorpe', 'fire retardant', 'كلب صغير تم تطعيمه', 'الحمار', 'الكس حلاق ممتاز', 'سلم على امك', 'المكان وسخ قليلا',
    'the room was dirty', 'my dog is a bitch', 'خدمة ممتازة', '', '  ']) {
    expect(reviewTextOk(t)).toBe(true);
  }
  expect(reviewTextOk(null)).toBe(true);
  expect(reviewTextOk(undefined)).toBe(true);
});
