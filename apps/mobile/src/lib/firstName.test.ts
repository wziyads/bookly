import { firstName } from './names';

test('the public first name keeps compound names whole', () => {
  expect(firstName('عبد الرحمن القحطاني')).toBe('عبد الرحمن');
  expect(firstName('أم كلثوم')).toBe('أم كلثوم');
  expect(firstName('سارة\tالعتيبي')).toBe('سارة');
  expect(firstName('  نورة  ')).toBe('نورة');
  expect(firstName('')).toBe('');
});
