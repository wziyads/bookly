import { joinList, separateNumbers } from './separator';

test('in Arabic a «·» that touches a number becomes «،», because the Arabic zero «٠» is a dot', () => {
  // «١ · ٣٠ ر.س» read as «٣٠٠١» in the business calendar.
  expect(separateNumbers('المكتملة: ١ · ٣٠ ر.س', 'ar')).toBe('المكتملة: ١، ٣٠ ر.س');
  expect(separateNumbers('١٤ جمادى الآخرة ١٤٤٨ هـ · ٢٤ نوفمبر ٢٠٢٦', 'ar')).toBe('١٤ جمادى الآخرة ١٤٤٨ هـ، ٢٤ نوفمبر ٢٠٢٦');
  expect(separateNumbers('نوفمبر ٢٠٢٦ · جمادى الآخرة', 'ar')).toBe('نوفمبر ٢٠٢٦، جمادى الآخرة');
});

test('a «·» between words stays', () => {
  expect(separateNumbers('حلاق · حي الصفراء · بريدة', 'ar')).toBe('حلاق · حي الصفراء · بريدة');
  expect(separateNumbers('صغير ٨٠ ر.س · متوسط ١٢٠ ر.س', 'ar')).toBe('صغير ٨٠ ر.س · متوسط ١٢٠ ر.س');
});

test('Latin digits and bidi marks next to the «·» count as a number too', () => {
  expect(separateNumbers('مجموعة · 3', 'ar')).toBe('مجموعة، 3');
  expect(separateNumbers('العميل · \u2066+966501234567\u2069', 'ar')).toBe('العميل، \u2066+966501234567\u2069');
});

test('English keeps «·»: Latin digits are not confused with it', () => {
  expect(separateNumbers('Completed: 1 · SAR 30', 'en')).toBe('Completed: 1 · SAR 30');
});

test('joinList joins with «·» and applies the same rule at each join', () => {
  expect(joinList(['قطة', 'صغير', '٣ سنوات'], 'ar')).toBe('قطة · صغير، ٣ سنوات');
  expect(joinList(['Cat', 'Small', '3 years'], 'en')).toBe('Cat · Small · 3 years');
  expect(joinList([], 'ar')).toBe('');
});

test('each join is decided on its own, with several in a row', () => {
  expect(separateNumbers('١ · ٢ · ٣', 'ar')).toBe('١، ٢، ٣');
  expect(separateNumbers('حلاق · ٣ موظفين · بريدة', 'ar')).toBe('حلاق، ٣ موظفين · بريدة');
  expect(separateNumbers('بدون فاصل', 'ar')).toBe('بدون فاصل');
});

test('a name in the other direction keeps to itself, so the date beside it stays in order', () => {
  // «ريم · 26 Jumada al-Akhirah» was drawn as "Jumada al-Akhirah 26 · ريم": iOS took the line's direction from its first letter.
  expect(joinList(['ريم', '26 Jumada al-Akhirah 1448 AH'], 'en')).toBe('\u2068ريم\u2069 · 26 Jumada al-Akhirah 1448 AH');
  expect(joinList(['Reem', 'قص', '٢٦ جمادى الآخرة'], 'ar')).toBe('\u2068Reem\u2069 · قص، ٢٦ جمادى الآخرة');
  // Alone on its line it has nothing to disturb.
  expect(joinList(['ريم'], 'en')).toBe('ريم');
});
