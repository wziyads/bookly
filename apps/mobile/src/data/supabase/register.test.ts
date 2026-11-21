import { liveFactory } from './register';

test('with empty or missing settings the factory returns null (demo mode)', () => {
  expect(liveFactory({})).toBeNull();
  expect(liveFactory({ EXPO_PUBLIC_SUPABASE_URL: '', EXPO_PUBLIC_SUPABASE_KEY: '' })).toBeNull();
  expect(liveFactory({ EXPO_PUBLIC_SUPABASE_URL: 'https://x.supabase.co', EXPO_PUBLIC_SUPABASE_KEY: '' })).toBeNull();
});
