import { parsePrice, parseWhole } from './numbers';

test('whole numbers accept Arabic digits and refuse anything out of range', () => {
  expect(parseWhole('٣٠', 5, 720)).toBe(30);
  expect(parseWhole(' 45 ', 5, 720)).toBe(45);
  expect(parseWhole('4', 5, 720)).toBeNull();
  expect(parseWhole('721', 5, 720)).toBeNull();
  expect(parseWhole('', 0, 120)).toBeNull();
  expect(parseWhole('3.5', 0, 120)).toBeNull();
  expect(parseWhole('0', 0, 120)).toBe(0);
});

test('prices accept Arabic digits and the Arabic decimal separator, at most two decimals', () => {
  expect(parsePrice('٤٥٫٥')).toBe(45.5);
  expect(parsePrice('30')).toBe(30);
  expect(parsePrice('0')).toBe(0);
  expect(parsePrice('12.345')).toBeNull();
  expect(parsePrice('-1')).toBeNull();
  expect(parsePrice('')).toBeNull();
  expect(parsePrice('abc')).toBeNull();
});
