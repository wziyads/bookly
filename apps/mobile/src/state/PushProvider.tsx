import { router } from 'expo-router';
import * as Notifications from 'expo-notifications';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';

import { getPushToken, type PushProblem } from '@/lib/push';

import { useAuth } from './AuthProvider';
import { useBackend } from './BackendProvider';

export type PushState = 'off' | 'on' | PushProblem | 'failed';
interface PushValue { state: PushState; enable(): Promise<void> }
const Ctx = createContext<PushValue>({ state: 'off', enable: async () => {} });

/** Only in-app paths from our own messages are followed. */
const openPath = (data: unknown): string | null => {
  const open = (data as { open?: unknown } | null)?.open;
  return typeof open === 'string' && /^\/[A-Za-z0-9/_-]*$/.test(open) ? open : null;
};

/**
 * Push on this device: shows notifications that arrive while the app is open, opens the screen a tapped one points
 * to, and (signed in, with permission already given) registers the device token once per session. The backend
 * removes the token again when the person signs out.
 */
export function PushProvider({ children }: { children: ReactNode }) {
  const backend = useBackend();
  const { status, session } = useAuth();
  // The state belongs to the person it was worked out for; anyone else (or nobody) starts at 'off'.
  const [result, setResult] = useState<{ user: string | null; state: PushState }>({ user: null, state: 'off' });
  const registeredFor = useRef<string | null>(null);
  const userId = status === 'ready' || status === 'needsProfile' ? session?.userId ?? null : null;
  const state: PushState = result.user === userId ? result.state : 'off';

  useEffect(() => {
    Notifications.setNotificationHandler({
      handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }),
    });
    const sub = Notifications.addNotificationResponseReceivedListener((response) => {
      const path = openPath(response.notification.request.content.data);
      if (path) router.push(path as never);
    });
    return () => sub.remove();
  }, []);

  const register = useCallback(async (user: string | null, ask: boolean) => {
    if (!user) return;
    let next: PushState;
    try {
      const token = await getPushToken(ask);
      if ('problem' in token) {
        // Not asked yet is not a refusal: stay quietly off until the person taps "turn on".
        next = token.problem === 'denied' && !ask ? 'off' : token.problem;
      } else {
        await backend.registerPushToken(token.token, token.platform);
        next = 'on';
      }
    } catch {
      next = 'failed';
    }
    setResult({ user, state: next });
  }, [backend]);

  useEffect(() => {
    if (!userId) { registeredFor.current = null; return; }
    if (registeredFor.current === userId) return;
    registeredFor.current = userId;
    // Without asking: the permission prompt only comes from the person's own tap (see NotificationsCard).
    void register(userId, false);
  }, [userId, register]);

  const value = useMemo(() => ({ state, enable: () => register(userId, true) }), [state, register, userId]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export const usePush = (): PushValue => useContext(Ctx);
