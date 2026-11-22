import { Redirect } from 'expo-router';
import type { ReactNode } from 'react';

import { useAuth } from '@/state/AuthProvider';
import { Loading } from '@/theme/ui';

/** Admin screens only for a signed-in admin; anyone else goes home. The database checks again on every call. */
export function AdminGate({ children }: { children: ReactNode }) {
  const { status, profile } = useAuth();
  if (status === 'loading') return <Loading />;
  if (status !== 'ready' || !profile?.isAdmin) return <Redirect href="/" />;
  return <>{children}</>;
}
