import { createContext, useContext, type ReactNode } from 'react';

type Now = () => Date;
export const realClock: Now = () => new Date();
const ClockContext = createContext<Now>(realClock);

/** Screens read "now" only through this, so tests can run on a fixed day. */
export function ClockProvider({ now, children }: { now: Now; children: ReactNode }) {
  return <ClockContext.Provider value={now}>{children}</ClockContext.Provider>;
}

export const useClock = (): Now => useContext(ClockContext);
