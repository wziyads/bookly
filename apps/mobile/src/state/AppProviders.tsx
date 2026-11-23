import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';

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
