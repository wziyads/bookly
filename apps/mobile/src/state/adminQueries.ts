import { useInfiniteQuery, useMutation, useQuery, useQueryClient, type InfiniteData } from '@tanstack/react-query';

import type { AdminBusiness, AdminBusinessReport, AdminCity, AdminPeriod, AdminReview } from '@/data/adminTypes';
import type { BusinessStatus } from '@/data/bizTypes';
import { toAppError, type AppError } from '@/lib/errors';

import { useBackend } from './BackendProvider';
import { qk } from './queries';

async function run<T>(f: () => Promise<T>): Promise<T> {
  try {
    return await f();
  } catch (e) {
    throw toAppError(e);
  }
}

export const aqk = {
  all: ['admin'] as const,
  businesses: (status?: BusinessStatus) => ['admin', 'businesses', status ?? 'all'] as const,
  periods: ['admin', 'periods'] as const,
  cities: ['admin', 'cities'] as const,
  businessReports: ['admin', 'businessReports'] as const,
};

export function useAdminBusinesses(status?: BusinessStatus) {
  const b = useBackend();
  return useQuery<AdminBusiness[], AppError>({ queryKey: aqk.businesses(status), queryFn: () => run(() => b.admin.listBusinesses(status)) });
}

/** The approved businesses with open reports (0068); asked only while the gate is on, so the live app calls nothing before 0068. */
export function useAdminBusinessReports() {
  const b = useBackend();
  return useQuery<AdminBusinessReport[], AppError>({
    queryKey: aqk.businessReports, queryFn: () => run(() => b.admin.listBusinessReports()), enabled: b.capabilities.businessReports,
  });
}

export function useAdminPeriods() {
  const b = useBackend();
  return useQuery<AdminPeriod[], AppError>({ queryKey: aqk.periods, queryFn: () => run(() => b.admin.listPeriods()) });
}

export function useAdminCities() {
  const b = useBackend();
  return useQuery<AdminCity[], AppError>({ queryKey: aqk.cities, queryFn: () => run(() => b.admin.listCities()) });
}

/** Any admin change: admin lists, and what customers see (search, cities, categories, business pages). */
export function useAdminAction<A, R>(fn: (args: A) => Promise<R>) {
  const qc = useQueryClient();
  return useMutation<R, AppError, A>({
    mutationFn: (args) => run(() => fn(args)),
    onSuccess: async () => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: aqk.all }),
        qc.invalidateQueries({ queryKey: qk.searchAll }),
        qc.invalidateQueries({ queryKey: qk.cities }),
        qc.invalidateQueries({ queryKey: qk.categories }),
        qc.invalidateQueries({ queryKey: ['business'] }),
      ]);
    },
  });
}

/** Newest reviews, 50 at a time; `reported`: only those with an open report, the oldest report first. */
export function useAdminReviews(hidden?: boolean, reported?: boolean) {
  const b = useBackend();
  return useInfiniteQuery<AdminReview[], AppError, InfiniteData<AdminReview[], number>, readonly unknown[], number>({
    queryKey: ['admin', 'reviews', hidden ?? 'all', reported ?? false],
    initialPageParam: 0,
    queryFn: ({ pageParam }) => run(() => b.admin.listReviews(hidden, pageParam, reported)),
    getNextPageParam: (last, pages) => (last.length < 50 ? undefined : pages.length * 50),
  });
}
