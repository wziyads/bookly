import { districtKey } from './district';

describe('districtKey', () => {
  test('spellings of one district share a key', () => {
    expect(districtKey('حي الصفراء')).toBe('الصفراء');
    expect(districtKey(' الصفراء ')).toBe('الصفراء');
    expect(districtKey('حى الصفراء')).toBe('الصفراء');
  });
  test('a lone «حي» is kept, as in the SQL', () => {
    expect(districtKey('حي')).toBe('حي');
  });
  test('empty stays empty', () => {
    expect(districtKey('')).toBe('');
  });
});
