import { coordPair, pastedPair } from './coords';

test('two numbers as map apps copy them', () => {
  expect(coordPair('26.335, 43.98')).toEqual(['26.335', '43.98']);
  expect(coordPair('  26.33500,43.98000 ')).toEqual(['26.33500', '43.98000']);
  expect(coordPair('(26.335 43.98)')).toEqual(['26.335', '43.98']);
  expect(coordPair('26.33500° N, 43.98000° E')).toEqual(['26.33500', '43.98000']);
  expect(coordPair('33.5° S, 70.6° W')).toEqual(['-33.5', '-70.6']);
  expect(coordPair('-33.5, -70.6')).toEqual(['-33.5', '-70.6']);
  expect(coordPair('٢٦٫٣٣٥، ٤٣٫٩٨')).toEqual(['26.335', '43.98']);
  expect(coordPair('\u200e26.335, 43.98\u200f')).toEqual(['26.335', '43.98']);
});

test('anything else is not a pair', () => {
  for (const s of ['', '26.335', '26,335', '26, 43', 'https://maps.app.goo.gl/abc', '26.335, 43.98, 5.0', '95.1, 43.9', '26.3, 190.5']) expect(coordPair(s)).toBeNull();
});

test('only when pasted: a field being typed in is left alone', () => {
  expect(pastedPair('', '26.335, 43.98')).toEqual(['26.335', '43.98']);
  expect(pastedPair('26.3', '26.335, 43.98')).toEqual(['26.335', '43.98']);
  expect(pastedPair('26.335, 43.', '26.335, 43.9')).toBeNull();
});
