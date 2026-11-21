import { useQueryClient } from '@tanstack/react-query';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';

import type { Profile, Session } from '@/data/types';
import { toAppError, type AppErrorCode } from '@/lib/errors';

import { useBackend } from './BackendProvider';
import { clearAllDrafts } from './draft';

export type AuthStatus = 'loading' | 'signedOut' | 'needsProfile' | 'ready';
export interface Auth {
  status: AuthStatus;
  session: Session | null;
  profile: Profile | null;
  /** Set while status is 'loading' because the profile could not be fetched; refreshProfile() retries. */
  profileError: AppErrorCode | null;
  refreshProfile(): Promise<void>;
  signOut(): Promise<void>;
}

const Ctx = createContext<Auth | null>(null);

const profileComplete = (p: Profile) => p.fullName.trim() !== '' && p.gender !== null && p.consentedAt !== null;

// One value, so a session never exists without its profile state.
interface State {
  loaded: boolean; // the first session lookup has finished
  session: Session | null;
  profile: Profile | null;
  profileState: 'loading' | 'loaded' | 'failed';
  error: AppErrorCode | null;
}
const INITIAL: State = { loaded: false, session: null, profile: null, profileState: 'loading', error: null };

export function AuthProvider({ children }: { children: ReactNode }) {
  const backend = useBackend();
  const qc = useQueryClient();
  const [state, setState] = useState<State>(INITIAL);
  const request = useRef(0); // every async write checks this, so a stale result is dropped
  const user = useRef<string | null | undefined>(undefined); // undefined until the first lookup
  const sessionRef = useRef<Session | null>(null);
  const loadedFor = useRef<string | null>(null); // user whose profile is currently held
  const eventSeen = useRef(false); // an auth event has been applied, so the initial lookup is stale
  const alive = useRef(true);
  // The last customer who was signed in; kept while signed out so an expired session that returns keeps its drafts.
  const lastUser = useRef<string | null>(null);

  const fetchProfile = useCallback(
    async (s: Session, id: number, quiet: boolean) => {
      try {
        const p = await backend.getProfile();
        if (!alive.current || id !== request.current) return;
        loadedFor.current = s.userId;
        setState((prev) => ({ ...prev, session: s, profile: p, profileState: 'loaded', error: null }));
      } catch (e) {
        if (!alive.current || id !== request.current) return;
        const code = toAppError(e).code;
        if (code === 'auth_required') setState({ ...INITIAL, loaded: true });
        else if (quiet) setState((prev) => (prev.profile ? prev : { ...prev, profileState: 'failed', error: code }));
        else setState((prev) => ({ ...prev, profile: null, profileState: 'failed', error: code }));
      }
    },
    [backend],
  );

  const apply = useCallback(
    async (s: Session | null) => {
      if (!alive.current) return;
      const id = ++request.current;
      const next = s?.userId ?? null;
      // One customer must never see another's cached data.
      if (user.current !== undefined && next !== user.current) qc.clear();
      user.current = next;
      // Booking drafts hold names, phones and notes: never show them to a different customer.
      if (next !== null) {
        if (lastUser.current !== null && lastUser.current !== next) clearAllDrafts();
        lastUser.current = next;
      }
      sessionRef.current = s;
      if (!s) {
        loadedFor.current = null;
        setState({ ...INITIAL, loaded: true });
        return;
      }
      // Same customer again (a token refresh): keep the loaded profile and refresh it quietly.
      if (loadedFor.current === s.userId) {
        setState((prev) => ({ ...prev, session: s }));
        await fetchProfile(s, id, true);
        return;
      }
      loadedFor.current = null;
      setState({ loaded: true, session: s, profile: null, profileState: 'loading', error: null });
      await fetchProfile(s, id, false);
    },
    [qc, fetchProfile],
  );

  useEffect(() => {
    alive.current = true;
    eventSeen.current = false;
    const off = backend.onAuthChange((s) => { eventSeen.current = true; void apply(s); });
    // The first lookup must not overwrite a newer auth event.
    backend.getSession().then(
      (s) => { if (!eventSeen.current) return apply(s); },
      () => { if (!eventSeen.current) return apply(null); },
    );
    return () => { alive.current = false; off(); };
  }, [backend, apply]);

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

  const refreshProfile = useCallback(async () => {
    const s = sessionRef.current;
    if (!s) return;
    const id = ++request.current;
    await fetchProfile(s, id, true);
  }, [fetchProfile]);

  const signOut = useCallback(async () => {
    // An explicit sign-out hands the phone to whoever is next.
    clearAllDrafts();
    lastUser.current = null;
    await backend.signOut();
  }, [backend]);

  const value = useMemo<Auth>(() => {
    const { loaded, session, profile, profileState, error } = state;
    const status: AuthStatus = !loaded
      ? 'loading'
      : !session
        ? 'signedOut'
        : profileState !== 'loaded' || !profile
          ? 'loading'
          : profileComplete(profile)
            ? 'ready'
            : 'needsProfile';
    return { status, session, profile, profileError: profileState === 'failed' ? error : null, refreshProfile, signOut };
  }, [state, refreshProfile, signOut]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth(): Auth {
  const a = useContext(Ctx);
  if (!a) throw new Error('useAuth needs an AuthProvider');
  return a;
}
