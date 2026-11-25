import AsyncStorage from '@react-native-async-storage/async-storage';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';

import type { Gender } from '@/data/types';

import { useAuth } from './AuthProvider';

const KEY = 'browse';

interface Saved { cityId: string | null; gender: Gender | null }
export interface Browse {
  cityId: string | null;
  gender: Gender | null;
  /** False until the saved choice has been read; screens wait for it before searching. */
  ready: boolean;
  setCity(id: string | null): void;
  setGender(g: Gender | null): void;
}

const BrowseContext = createContext<Browse | null>(null);

function parse(raw: string | null): Saved {
  try {
    const v = raw ? (JSON.parse(raw) as Partial<Saved>) : {};
    return { cityId: typeof v.cityId === 'string' ? v.cityId : null, gender: v.gender === 'male' || v.gender === 'female' ? v.gender : null };
  } catch {
    return { cityId: null, gender: null };
  }
}

/** City and men/women choice, shared by every discovery screen and saved on the device. */
export function BrowseProvider({ children }: { children: ReactNode }) {
  const { profile, session } = useAuth();
  const userId = session?.userId ?? null;
  const [saved, setSaved] = useState<Saved>({ cityId: null, gender: null });
  const [ready, setReady] = useState(false);
  const readyRef = useRef(false);
  const latest = useRef<Saved>(saved);
  // Fields the customer set before the stored value finished loading; they win over it.
  const chosen = useRef<Partial<Saved>>({});

  const persist = (next: Saved) => {
    AsyncStorage.setItem(KEY, JSON.stringify(next)).catch(() => {});
  };

  useEffect(() => {
    let live = true;
    AsyncStorage.getItem(KEY)
      .then(parse, () => parse(null))
      .then((s) => {
        if (!live) return;
        const next = { ...s, ...chosen.current };
        latest.current = next;
        setSaved(next);
        readyRef.current = true;
        setReady(true);
        if (Object.keys(chosen.current).length > 0) persist(next);
      });
    return () => { live = false; };
  }, []);

  // A signed-in person leaving (sign-out or deletion) hands the phone on: the next person starts from the default.
  const lastUser = useRef<string | null>(null);
  useEffect(() => {
    const left = lastUser.current !== null && userId === null;
    lastUser.current = userId;
    if (!left) return;
    chosen.current = {};
    const empty = { cityId: null, gender: null };
    latest.current = empty;
    setSaved(empty);
    if (readyRef.current) persist(empty);
  }, [userId]);

  const update = useCallback((patch: Partial<Saved>) => {
    chosen.current = { ...chosen.current, ...patch };
    const next = { ...latest.current, ...patch };
    latest.current = next;
    setSaved(next);
    if (readyRef.current) persist(next);
  }, []);
  const setCity = useCallback((id: string | null) => update({ cityId: id }), [update]);
  const setGender = useCallback((g: Gender | null) => update({ gender: g }), [update]);

  const value = useMemo<Browse>(
    () => ({ cityId: saved.cityId, gender: saved.gender ?? profile?.gender ?? null, ready, setCity, setGender }),
    [saved, profile?.gender, ready, setCity, setGender],
  );
  return <BrowseContext.Provider value={value}>{children}</BrowseContext.Provider>;
}

export function useBrowse(): Browse {
  const b = useContext(BrowseContext);
  if (!b) throw new Error('useBrowse needs BrowseProvider');
  return b;
}
