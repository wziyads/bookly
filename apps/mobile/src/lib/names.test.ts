import { localName, initials } from './names';

test('English when asked for and present', () => expect(localName('حلاق', 'Barber', 'en')).toBe('Barber'));
test('Arabic when the English name is empty', () => expect(localName('حلاق', '', 'en')).toBe('حلاق'));
test('Arabic for the Arabic language', () => expect(localName('حلاق', 'Barber', 'ar')).toBe('حلاق'));

describe('initials', () => {
  it.each([
    ['محمد الحربي', 'م ح'], // not the ا of ال
    ['نورة العنزي', 'ن ع'],
    ['سارة', 'س'],
    ['إلهام الياسر', 'إ ي'],
    ['الهام محمد', 'ا م'], // ال belongs to a first name
    ['عبد الرحمن السالم', 'ع س'],
    ['محمد بن خالد', 'م خ'],
    ['فهد آل سعود', 'ف س'],
    ['محمد بن', 'م'],
    ['  Omar   Al-Harbi ', 'OA'],
    ['', ''],
  ])('%s: %s', (name, shown) => {
    expect(initials(name)).toBe(shown);
  });
});
