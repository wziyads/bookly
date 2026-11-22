import type { Profile } from '@/data/types';

import { profileComplete } from './profile';

const base: Profile = { id: 'u', fullName: 'سارة', phone: null, gender: 'female', locale: 'ar', hijriFirst: true, consentedAt: '2026-11-01T00:00:00Z', isAdmin: false };

test('a profile needs a name, a gender and consent', () => {
  expect(profileComplete(base)).toBe(true);
  expect(profileComplete({ ...base, fullName: '  ' })).toBe(false);
  expect(profileComplete({ ...base, gender: null })).toBe(false);
  expect(profileComplete({ ...base, consentedAt: null })).toBe(false);
});
