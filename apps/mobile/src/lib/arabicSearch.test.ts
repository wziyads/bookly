import { matchesName, normalizeArabic } from './arabicSearch';

test('normalizes the Arabic spelling variants the database normalizes', () => {
  expect(normalizeArabic('أَلْأناقـة')).toBe('الاناقه');
  expect(normalizeArabic('إسراء')).toBe('اسراء');
  expect(normalizeArabic('مستشفى')).toBe('مستشفي');
  expect(normalizeArabic('  صالون   الأناقة ')).toBe('صالون الاناقه');
  expect(normalizeArabic('BARBER')).toBe('barber');
});

test('a name matches when the normalized query is inside either name', () => {
  expect(matchesName('اناقه', 'صالون الأناقة للرجال', 'Al Anaqa Men Salon')).toBe(true);
  expect(matchesName('anaqa', 'صالون الأناقة للرجال', 'Al Anaqa Men Salon')).toBe(true);
  expect(matchesName('سبا', 'صالون الأناقة للرجال', 'Al Anaqa Men Salon')).toBe(false);
  expect(matchesName('   ', 'x', 'y')).toBe(true);
});
