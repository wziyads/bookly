import { liveFactory } from './register';

test('with empty or missing settings the factory returns null (demo mode)', () => {
  expect(liveFactory({})).toBeNull();
  expect(liveFactory({ EXPO_PUBLIC_SUPABASE_URL: '', EXPO_PUBLIC_SUPABASE_KEY: '' })).toBeNull();
  expect(liveFactory({ EXPO_PUBLIC_SUPABASE_URL: 'https://x.supabase.co', EXPO_PUBLIC_SUPABASE_KEY: '' })).toBeNull();
});

test('with both settings present the factory gives a live backend', () => {
  const b = liveFactory({ EXPO_PUBLIC_SUPABASE_URL: 'https://x.supabase.co', EXPO_PUBLIC_SUPABASE_KEY: 'k' });
  expect(b?.mode).toBe('live');
});

test('the key may come as EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY (the name `eas integrations:supabase:connect` writes)', () => {
  const b = liveFactory({ EXPO_PUBLIC_SUPABASE_URL: 'https://x.supabase.co', EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'k' });
  expect(b?.mode).toBe('live');
  // empty under both names is still demo mode
  expect(liveFactory({ EXPO_PUBLIC_SUPABASE_URL: 'https://x.supabase.co', EXPO_PUBLIC_SUPABASE_KEY: '', EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: '' })).toBeNull();
});
