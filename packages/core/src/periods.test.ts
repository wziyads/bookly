import { expect, it } from 'vitest';
import { calendarPeriods } from './periods';

it('finds Ramadan and both Eids for 1447', () => {
  expect(calendarPeriods(1447)).toEqual([
    { kind: 'ramadan', startsOn: '2026-02-18', endsOn: '2026-03-19' },
    { kind: 'eid_fitr', startsOn: '2026-03-20', endsOn: '2026-03-22' },
    { kind: 'eid_adha', startsOn: '2026-05-27', endsOn: '2026-05-30' },
  ]);
});
