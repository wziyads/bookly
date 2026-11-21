import type { ReactNode } from 'react';

import { useAuth } from '@/state/AuthProvider';

import { ProfileLoadFailed } from './ProfileLoadFailed';

/** Replaces the app with the retry view while a signed-in customer's profile cannot be loaded. */
export function AuthGate({ children }: { children: ReactNode }) {
  const { profileError } = useAuth();
  return profileError ? <ProfileLoadFailed /> : <>{children}</>;
}
