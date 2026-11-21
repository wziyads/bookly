import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';

import type { Backend } from '@/data/backend';

import { AuthProvider } from './AuthProvider';
import { BackendProvider } from './BackendProvider';
import { BrowseProvider } from './browse';
import { ClockProvider } from './clock';
import { shouldRetry } from './queries';

const makeClient = () => new QueryClient({ defaultOptions: { queries: { retry: shouldRetry } } });

const realNow = () => new Date();

export function AppProviders({ backend, queryClient, now = realNow, children }: { backend?: Backend; queryClient?: QueryClient; now?: () => Date; children: ReactNode }) {
  const [client] = useState(() => queryClient ?? makeClient());
  return (
    <BackendProvider backend={backend}>
      <QueryClientProvider client={client}>
        <AuthProvider>
          <ClockProvider now={now}>
            <BrowseProvider>{children}</BrowseProvider>
          </ClockProvider>
        </AuthProvider>
      </QueryClientProvider>
    </BackendProvider>
  );
}
