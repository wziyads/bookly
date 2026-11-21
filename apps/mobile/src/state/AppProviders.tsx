import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';

import type { Backend } from '@/data/backend';

import { AuthProvider } from './AuthProvider';
import { BackendProvider } from './BackendProvider';
import { shouldRetry } from './queries';

const makeClient = () => new QueryClient({ defaultOptions: { queries: { retry: shouldRetry } } });

export function AppProviders({ backend, queryClient, children }: { backend?: Backend; queryClient?: QueryClient; children: ReactNode }) {
  const [client] = useState(() => queryClient ?? makeClient());
  return (
    <BackendProvider backend={backend}>
      <QueryClientProvider client={client}>
        <AuthProvider>{children}</AuthProvider>
      </QueryClientProvider>
    </BackendProvider>
  );
}
