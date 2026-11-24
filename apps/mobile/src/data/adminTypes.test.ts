import { isResubmitted } from './adminTypes';

const STAMP = '2026-11-24T08:00:00.000Z';

test('only a pending business with a stamp is resubmitted', () => {
  expect(isResubmitted({ status: 'pending', statusChangedAt: STAMP })).toBe(true);
  expect(isResubmitted({ status: 'pending', statusChangedAt: null })).toBe(false);
  for (const status of ['rejected', 'approved', 'suspended'] as const) expect(isResubmitted({ status, statusChangedAt: STAMP })).toBe(false);
});
