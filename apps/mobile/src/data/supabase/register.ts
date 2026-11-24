import { registerLiveBackend } from '@/state/BackendProvider';

import type { Backend } from '../backend';
import { createSupabaseBackend } from './supabaseBackend';

/**
 * The live backend when both settings are present, else null (the app then runs on demo data). The key may be named
 * EXPO_PUBLIC_SUPABASE_KEY or EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY (the name `eas integrations:supabase:connect` writes).
 */
export function liveFactory(env: Record<string, string | undefined> = process.env): Backend | null {
  const url = env.EXPO_PUBLIC_SUPABASE_URL;
  const key = env.EXPO_PUBLIC_SUPABASE_KEY || env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  return url && key ? createSupabaseBackend(url, key) : null;
}

// Expo inlines EXPO_PUBLIC_ variables only for direct `process.env.NAME` reads.
registerLiveBackend(() => liveFactory({
  EXPO_PUBLIC_SUPABASE_URL: process.env.EXPO_PUBLIC_SUPABASE_URL,
  EXPO_PUBLIC_SUPABASE_KEY: process.env.EXPO_PUBLIC_SUPABASE_KEY,
  EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
}));
