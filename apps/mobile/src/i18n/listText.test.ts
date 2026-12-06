import { setLanguage } from './index';
import { listText } from './listText';

afterEach(() => setLanguage('ar'));

test("each language has its own comma, and empty parts are left out", async () => {
  expect(listText(['قسم الرجال', null, 'قسم النساء', ''])).toBe('قسم الرجال، قسم النساء');
  await setLanguage('en');
  expect(listText(["Men's section", undefined, "Women's section"])).toBe("Men's section, Women's section");
  // A name in the other direction keeps to itself (see isolateOther).
  expect(listText(['ريم', 'Reem'])).toBe('\u2068ريم\u2069, Reem');
});
