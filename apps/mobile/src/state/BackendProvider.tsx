import { createContext, useContext, useState, type ReactNode } from 'react';

import type { Backend } from '@/data/backend';
import { createDemoBackend } from '@/data/demo/demoBackend';

type LiveFactory = () => Backend | null;
let liveFactory: LiveFactory | null = null;

/** Lets the live backend plug in without this module importing it. The factory returns null when it is not configured. */
export function registerLiveBackend(factory: () => Backend | null): void {
  liveFactory = factory;
}

const Ctx = createContext<Backend | null>(null);

/** Uses the `backend` prop if given, else the registered live backend, else a demo backend. Chosen once. */
export function BackendProvider({ backend, children }: { backend?: Backend; children: ReactNode }) {
  const [chosen] = useState<Backend>(() => backend ?? liveFactory?.() ?? createDemoBackend());
  return <Ctx.Provider value={chosen}>{children}</Ctx.Provider>;
}

export function useBackend(): Backend {
  const b = useContext(Ctx);
  if (!b) throw new Error('useBackend needs a BackendProvider');
  return b;
}
