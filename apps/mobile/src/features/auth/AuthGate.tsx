import type { ReactNode } from 'react';

import { useAuth } from '@/state/AuthProvider';
import { useSyncLocale } from '@/state/useSyncLocale';

import { ProfileLoadFailed } from './ProfileLoadFailed';

/** Replaces the app with the retry view while a signed-in customer's profile cannot be loaded. */
export function AuthGate({ children }: { children: ReactNode }) {
  const { profileError } = useAuth();
  useSyncLocale();
  return profileError ? <ProfileLoadFailed /> : <>{children}</>;
}
