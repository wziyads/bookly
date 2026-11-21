import { AppError } from '@/lib/errors';

import { shouldRetry } from './queries';

test('only a network failure is retried', () => {
  expect(shouldRetry(0, new AppError('network'))).toBe(true);
  expect(shouldRetry(0, new AppError('not_found'))).toBe(false);
  expect(shouldRetry(2, new AppError('network'))).toBe(false);
});
