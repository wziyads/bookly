import { localName } from './names';

test('English when asked for and present', () => expect(localName('حلاق', 'Barber', 'en')).toBe('Barber'));
test('Arabic when the English name is empty', () => expect(localName('حلاق', '', 'en')).toBe('حلاق'));
test('Arabic for the Arabic language', () => expect(localName('حلاق', 'Barber', 'ar')).toBe('حلاق'));
