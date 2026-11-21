import AsyncStorage from '@react-native-async-storage/async-storage';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

import { useAuth } from './AuthProvider';

export type AppMode = 'customer' | 'business';
export interface ModeValue {
  /** False until the remembered choice has been read for the current user. */
  ready: boolean;
  mode: AppMode;
  businessId: string | null;
  enterBusiness(id: string): Promise<void>;
  leaveBusiness(): Promise<void>;
}

const KEY = 'mode';
const Ctx = createContext<ModeValue | null>(null);

async function forget() {
  try { await AsyncStorage.removeItem(KEY); } catch { /* nothing to undo */ }
}

/** Customer or business mode, remembered per user. Signing out, or another user signing in, returns to customer mode. */
export function ModeProvider({ children }: { children: ReactNode }) {
  const { status, session } = useAuth();
  const userId = session?.userId ?? null;
  const [state, setState] = useState<{ user: string | null; businessId: string | null; ready: boolean }>({ user: null, businessId: null, ready: false });

  useEffect(() => {
    if (status === 'loading') return;
    let live = true;
    if (!userId) {
      // Signed out: the value below already says customer mode; also drop what was read for the last user,
      // so signing in again cannot briefly show their old business.
      void forget().then(() => { if (live) setState({ user: null, businessId: null, ready: false }); });
      return () => { live = false; };
    }
    (async () => {
      let businessId: string | null = null;
      try {
        const raw = await AsyncStorage.getItem(KEY);
        const saved = raw ? (JSON.parse(raw) as { userId?: string; businessId?: string }) : null;
        if (saved?.userId === userId && typeof saved.businessId === 'string') businessId = saved.businessId;
        else if (saved) await forget();
      } catch {
        await forget();
      }
      if (live) setState({ user: userId, businessId, ready: true });
    })();
    return () => { live = false; };
  }, [status, userId]);

  const enterBusiness = useCallback(async (id: string) => {
    if (!userId) return;
    setState({ user: userId, businessId: id, ready: true });
    try { await AsyncStorage.setItem(KEY, JSON.stringify({ userId, businessId: id })); } catch { /* still in business mode for this run */ }
  }, [userId]);

  const leaveBusiness = useCallback(async () => {
    setState((s) => ({ ...s, businessId: null }));
    await forget();
  }, []);

  const value = useMemo<ModeValue>(() => {
    // A result read for another user (mid-switch) does not count.
    const current = state.ready && state.user === userId;
    const businessId = current ? state.businessId : null;
    return {
      ready: current || (!userId && status !== 'loading'),
      mode: businessId ? 'business' : 'customer',
      businessId,
      enterBusiness,
      leaveBusiness,
    };
  }, [state, userId, status, enterBusiness, leaveBusiness]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useMode(): ModeValue {
  const v = useContext(Ctx);
  if (!v) throw new Error('useMode must be used inside ModeProvider');
  return v;
}
