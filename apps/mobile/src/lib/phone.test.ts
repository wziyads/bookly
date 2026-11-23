import { normalizeSaPhone } from './phone';

test('accepted forms', () => {
  expect(normalizeSaPhone('٠٥٠ ١٢٣ ٤٥٦٧')).toBe('+966501234567');
  expect(normalizeSaPhone('+966 50 123 4567')).toBe('+966501234567');
  expect(normalizeSaPhone('966501234567')).toBe('+966501234567');
  expect(normalizeSaPhone('501234567')).toBe('+966501234567');
  expect(normalizeSaPhone('0501234567')).toBe('+966501234567');
  expect(normalizeSaPhone('00966501234567')).toBe('+966501234567');
  expect(normalizeSaPhone('050-123-4567')).toBe('+966501234567');
  expect(normalizeSaPhone('+966 0501234567')).toBe('+966501234567');
  expect(normalizeSaPhone('00966 0501234567')).toBe('+966501234567');
});
test('rejected forms', () => {
  expect(normalizeSaPhone('0412345678')).toBeNull();
  expect(normalizeSaPhone('05012345')).toBeNull();
  expect(normalizeSaPhone('')).toBeNull();
  expect(normalizeSaPhone('05012345678')).toBeNull();
  expect(normalizeSaPhone('abc')).toBeNull();
});
