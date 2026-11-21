import { glyphFor } from './Icon';

test('chevron-forward points the reading direction', () => {
  expect(glyphFor('chevron-forward', false)).toBe('chevron-forward');
  expect(glyphFor('chevron-forward', true)).toBe('chevron-back');
});
test('other icons are not mirrored', () => expect(glyphFor('home', true)).toBe(glyphFor('home', false)));
