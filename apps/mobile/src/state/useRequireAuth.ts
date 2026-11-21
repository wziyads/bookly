import { useRouter } from 'expo-router';
import { useCallback } from 'react';

import { useAuth } from './AuthProvider';

/** The returned function sends a customer who is not ready to sign in (or onboarding) and returns false. */
export function useRequireAuth(): (returnTo: string) => boolean {
  const { status } = useAuth();
  const router = useRouter();
  return useCallback(
    (returnTo: string) => {
      if (status === 'ready') return true;
      if (status === 'loading') return false;
      const page = status === 'signedOut' ? 'sign-in' : 'onboarding';
      router.push(`/(auth)/${page}?returnTo=${encodeURIComponent(returnTo)}`);
      return false;
    },
    [status, router],
  );
}

/** A return path from route params, only if it stays inside the app. */
export const safeReturnTo = (v: string | string[] | undefined): string => {
  const s = Array.isArray(v) ? v[0] : v;
  return s && s.startsWith('/') && !s.startsWith('//') && !s.includes('\\') ? s : '/';
};
