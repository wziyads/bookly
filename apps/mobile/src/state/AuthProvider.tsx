import { useQueryClient } from '@tanstack/react-query';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';

import type { Profile, Session } from '@/data/types';
import { toAppError } from '@/lib/errors';

import { useBackend } from './BackendProvider';
import { qk } from './queries';

export type AuthStatus = 'loading' | 'signedOut' | 'needsProfile' | 'ready';
export interface Auth {
  status: AuthStatus;
  session: Session | null;
  profile: Profile | null;
  refreshProfile(): Promise<void>;
  signOut(): Promise<void>;
}

const Ctx = createContext<Auth | null>(null);

const profileComplete = (p: Profile) => p.fullName.trim() !== '' && p.gender !== null && p.consentedAt !== null;

export function AuthProvider({ children }: { children: ReactNode }) {
  const backend = useBackend();
  const qc = useQueryClient();
  const [loaded, setLoaded] = useState(false);
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const alive = useRef(true);

  const loadProfile = useCallback(async () => {
    try {
      const p = await backend.getProfile();
      if (alive.current) setProfile(p);
    } catch (e) {
      // Without a profile the customer cannot book; treat a lost session as signed out.
      if (alive.current && toAppError(e).code === 'auth_required') { setSession(null); setProfile(null); }
    }
  }, [backend]);

  useEffect(() => {
    alive.current = true;
    const apply = async (s: Session | null) => {
      if (!alive.current) return;
      setSession(s);
      if (s) await loadProfile();
      else {
        setProfile(null);
        qc.removeQueries({ queryKey: qk.myBookings });
      }
    };
    const off = backend.onAuthChange((s) => { void apply(s); });
    backend.getSession().then(apply, () => apply(null)).finally(() => { if (alive.current) setLoaded(true); });
    return () => { alive.current = false; off(); };
  }, [backend, loadProfile, qc]);

  // Any hook that is told the customer is not signed in ends the session here.
  useEffect(() => {
    const drop = (error: unknown) => {
      if (toAppError(error).code === 'auth_required') void backend.signOut().catch(() => {});
    };
    const offQ = qc.getQueryCache().subscribe((e) => {
      if (e.type === 'updated' && e.action.type === 'error') drop(e.action.error);
    });
    const offM = qc.getMutationCache().subscribe((e) => {
      if (e.type === 'updated' && e.action.type === 'error') drop(e.action.error);
    });
    return () => { offQ(); offM(); };
  }, [backend, qc]);

  const signOut = useCallback(async () => {
    await backend.signOut();
  }, [backend]);

  const value = useMemo<Auth>(() => {
    const status: AuthStatus = !loaded ? 'loading' : !session ? 'signedOut' : !profile || !profileComplete(profile) ? 'needsProfile' : 'ready';
    return { status, session, profile, refreshProfile: loadProfile, signOut };
  }, [loaded, session, profile, loadProfile, signOut]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth(): Auth {
  const a = useContext(Ctx);
  if (!a) throw new Error('useAuth needs an AuthProvider');
  return a;
}
