import { QueryClient, QueryClientProvider, focusManager, onlineManager } from '@tanstack/react-query';
import { addNetworkStateListener, getNetworkStateAsync, type NetworkState } from 'expo-network';
import { useEffect, useState, type ReactNode } from 'react';
import { AppState, Platform } from 'react-native';

import type { Backend } from '@/data/backend';

import { AuthProvider } from './AuthProvider';
import { BackendProvider } from './BackendProvider';
import { PushProvider } from './PushProvider';
import { BrowseProvider } from './browse';
import { ClockProvider, realClock } from './clock';
import { ModeProvider } from './mode';
import { shouldRetry } from './queries';

// `always`: being offline never pauses a request. By default React Query would leave a screen loading for as long as the phone is
// offline, and keep a tapped booking to send it later, when the customer may have moved on. Here both fail at once with the usual
// error. `always` turns refetching on reconnect off, so it is asked for by name.
export const makeQueryClient = () =>
  new QueryClient({
    defaultOptions: {
      queries: { retry: shouldRetry, networkMode: 'always', refetchOnReconnect: true },
      mutations: { networkMode: 'always' },
    },
  });

// Reachable, not just connected: Android joins a network a moment before the internet works on it. A phone that cannot say is online.
const reportConnection = (s: NetworkState) => onlineManager.setOnline(s.isInternetReachable ?? s.isConnected ?? true);

export function AppProviders({ backend, queryClient, now = realClock, children }: { backend?: Backend; queryClient?: QueryClient; now?: () => Date; children: ReactNode }) {
  const [client] = useState(() => queryClient ?? makeQueryClient());
  // React Query has no idea what "focus" means on a phone: tell it when the app is active, so stale queries on screen refetch on return.
  // Web keeps React Query's own visibilitychange handling.
  useEffect(() => {
    if (Platform.OS === 'web') return;
    const sub = AppState.addEventListener('change', (s) => focusManager.setFocused(s === 'active'));
    return () => {
      sub.remove();
      focusManager.setFocused(undefined); // hand control back to React Query's default check
    };
  }, []);
  // The same for the connection: when it comes back, stale queries on screen refetch. Web keeps the browser's online and offline events.
  useEffect(() => {
    if (Platform.OS === 'web') return;
    let heard = false;
    const sub = addNetworkStateListener((s) => {
      heard = true;
      reportConnection(s);
    });
    // Android reports changes only, so ask how things are at the start. A change that was heard meanwhile is newer.
    getNetworkStateAsync().then((s) => { if (!heard) reportConnection(s); }, () => {});
    return () => {
      heard = true;
      sub.remove();
      onlineManager.setOnline(true);
    };
  }, []);
  return (
    <BackendProvider backend={backend}>
      <QueryClientProvider client={client}>
        <AuthProvider>
          <ModeProvider>
            <ClockProvider now={now}>
              <BrowseProvider>
                <PushProvider>{children}</PushProvider>
              </BrowseProvider>
            </ClockProvider>
          </ModeProvider>
        </AuthProvider>
      </QueryClientProvider>
    </BackendProvider>
  );
}
