import { isRunningInExpoGo } from 'expo';
import { useIsFocused } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useSyncExternalStore } from 'react';
import { Platform } from 'react-native';

// How many dark headers are in front right now: more than one for a moment while one screen replaces another.
let inFront = 0;
const listeners = new Set<() => void>();
const add = (n: number) => { inFront += n; listeners.forEach((l) => l()); };
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };

/** A light clock and battery over a dark header, only while its screen is in front (Home stays mounted under pushed screens). */
export function LightStatusBar() {
  const focused = useIsFocused();
  useEffect(() => {
    if (!focused) return;
    add(1);
    return () => add(-1);
  }, [focused]);
  return focused ? <StatusBar style="light" /> : null;
}

/**
 * Options for the root stack. On iOS its screens answer for the status bar and do not ask `StatusBar`, so the style has to be one of
 * their options. Expo Go's own settings do not allow that (it would only log an error), so there the bar stays dark.
 */
export function useStatusBarOptions(): { statusBarStyle?: 'light' | 'auto' } {
  const light = useSyncExternalStore(subscribe, () => inFront > 0, () => false);
  if (Platform.OS !== 'ios' || isRunningInExpoGo()) return {};
  return { statusBarStyle: light ? 'light' : 'auto' };
}
