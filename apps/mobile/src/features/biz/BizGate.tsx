import { Redirect } from 'expo-router';
import { createContext, useContext, useEffect, type ReactNode } from 'react';

import type { MyBusiness } from '@/data/bizTypes';
import { useMyBusinesses } from '@/state/bizQueries';
import { useMode } from '@/state/mode';
import { ErrorState, Loading } from '@/theme/ui';

export interface BizContext { business: MyBusiness; isOwner: boolean }
const Ctx = createContext<BizContext | null>(null);

export type BizTab = 'calendar' | 'clients' | 'manage' | 'more';
/** The business tabs a role sees: staff get their calendar and More only. */
export const bizTabs = (isOwner: boolean): BizTab[] => (isOwner ? ['calendar', 'clients', 'manage', 'more'] : ['calendar', 'more']);

/** Business mode only: resolves the chosen business and the user's role in it, or goes back to customer mode. */
export function BizGate({ children }: { children: ReactNode }) {
  const { ready, mode, businessId, leaveBusiness } = useMode();
  const mine = useMyBusinesses();
  const business = mine.data?.find((b) => b.id === businessId) ?? null;
  const gone = mine.isSuccess && businessId !== null && business === null;

  useEffect(() => {
    if (gone) void leaveBusiness();
  }, [gone, leaveBusiness]);

  if (!ready) return <Loading />;
  if (mode !== 'business' || gone) return <Redirect href="/" />;
  if (mine.isPending) return <Loading />;
  if (mine.isLoadingError) return <ErrorState code={mine.error.code} onRetry={() => void mine.refetch()} />;
  if (!business) return <Loading />;
  return <Ctx.Provider value={{ business, isOwner: business.role === 'owner' }}>{children}</Ctx.Provider>;
}

export function useBiz(): BizContext {
  const v = useContext(Ctx);
  if (!v) throw new Error('useBiz must be used inside BizGate');
  return v;
}
