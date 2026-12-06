import { isRunningInExpoGo } from 'expo';
import { useIsFocused } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useContext, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Platform, type LayoutChangeEvent, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';

// How many dark headers are in front right now: more than one for a moment while one screen replaces another.
let inFront = 0;
const listeners = new Set<() => void>();
const add = (n: number) => { inFront += n; listeners.forEach((l) => l()); };
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };

/**
 * A light clock and battery over a dark header, only while its screen is in front (Home stays mounted under pushed screens).
 * `on` is false once the header has scrolled away from under the clock (`useHeaderScroll`).
 */
export function LightStatusBar({ on = true }: { on?: boolean }) {
  const light = useIsFocused() && on;
  useEffect(() => {
    if (!light) return;
    add(1);
    return () => add(-1);
  }, [light]);
  return light ? <StatusBar style="light" /> : null;
}

/**
 * For a page whose dark header scrolls with it: `under` is whether the header is still behind the clock. `scroll` goes on the
 * ScrollView, and `onHeaderLayout` on the header unless its height is given.
 */
export function useHeaderScroll(fixedHeight?: number) {
  const top = useContext(SafeAreaInsetsContext)?.top ?? 0;
  const [under, setUnder] = useState(true);
  const height = useRef(Infinity);
  const y = useRef(0);
  const update = () => setUnder(y.current < (fixedHeight ?? height.current) - top / 2);
  return {
    under,
    onHeaderLayout: (e: LayoutChangeEvent) => { height.current = e.nativeEvent.layout.height; update(); },
    scroll: {
      onScroll: (e: NativeSyntheticEvent<NativeScrollEvent>) => { y.current = e.nativeEvent.contentOffset.y; update(); },
      scrollEventThrottle: 16,
    },
  };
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
