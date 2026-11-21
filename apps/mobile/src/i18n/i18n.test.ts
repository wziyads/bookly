import { ar } from './ar';
import { en } from './en';
import { initI18n, setLanguage } from './index';

const keys = (o: object, p = ''): string[] =>
  Object.entries(o).flatMap(([k, v]) => (typeof v === 'object' ? keys(v, `${p}${k}.`) : [`${p}${k}`]));

test('ar and en have the same keys', () => expect(keys(ar).sort()).toEqual(keys(en).sort()));
test('no empty strings', () => {
  for (const d of [ar, en]) expect(JSON.stringify(d)).not.toMatch(/:""/);
});
test('default language is Arabic', async () => expect(await initI18n()).toBe('ar'));
test('the choice is remembered', async () => {
  await setLanguage('en');
  expect(await initI18n()).toBe('en');
});
