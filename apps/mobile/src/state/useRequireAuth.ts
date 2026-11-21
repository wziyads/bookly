import { useRouter, type Href } from 'expo-router';
import { useCallback } from 'react';

import { useAuth } from './AuthProvider';

/**
 * The returned function sends a customer who is not ready to sign in (or onboarding) and returns false.
 * With `replace`, the current screen is replaced instead of being kept underneath.
 */
export function useRequireAuth(): (returnTo: string, opts?: { replace?: boolean }) => boolean {
  const { status } = useAuth();
  const router = useRouter();
  return useCallback(
    (returnTo: string, opts?: { replace?: boolean }) => {
      if (status === 'ready') return true;
      if (status === 'loading') return false;
      const page = status === 'signedOut' ? 'sign-in' : 'onboarding';
      const href = `/(auth)/${page}?returnTo=${encodeURIComponent(returnTo)}` as const;
      if (opts?.replace) router.replace(href);
      else router.push(href);
      return false;
    },
    [status, router],
  );
}

/** A return path from route params, only if it stays inside the app. */
export const safeReturnTo = (v: string | string[] | undefined): Href => {
  const s = Array.isArray(v) ? v[0] : v;
  return s && s.startsWith('/') && !s.startsWith('//') && !s.includes('\\') ? (s as Href) : '/';
};
