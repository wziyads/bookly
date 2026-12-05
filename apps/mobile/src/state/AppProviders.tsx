import { QueryClient, QueryClientProvider, focusManager } from '@tanstack/react-query';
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

const makeClient = () => new QueryClient({ defaultOptions: { queries: { retry: shouldRetry } } });

export function AppProviders({ backend, queryClient, now = realClock, children }: { backend?: Backend; queryClient?: QueryClient; now?: () => Date; children: ReactNode }) {
  const [client] = useState(() => queryClient ?? makeClient());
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
