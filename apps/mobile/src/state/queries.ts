import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import type { BookingInput, SearchFilters, SlotQuery } from '@/data/types';
import { toAppError, type AppError } from '@/lib/errors';

import { useBackend } from './BackendProvider';

export const qk = {
  cities: ['cities'] as const,
  categories: ['categories'] as const,
  search: (f: SearchFilters) => ['search', f] as const,
  business: (id: string) => ['business', id] as const,
  /** Prefix of every slots query; invalidate this after a booking change. */
  slots: ['slots'] as const,
  slotsFor: (q: SlotQuery) => ['slots', q] as const,
  /** Prefix of every my-bookings query. */
  myBookings: ['myBookings'] as const,
  myBookingsList: (upcoming: boolean) => ['myBookings', upcoming] as const,
};

/** Only a dropped connection is worth retrying; every other AppError would fail again. */
export const shouldRetry = (count: number, error: unknown): boolean =>
  count < 2 && toAppError(error).code === 'network';

async function run<T>(f: () => Promise<T>): Promise<T> {
  try {
    return await f();
  } catch (e) {
    throw toAppError(e);
  }
}

export function useCities() {
  const b = useBackend();
  return useQuery<Awaited<ReturnType<typeof b.listCities>>, AppError>({ queryKey: qk.cities, queryFn: () => run(() => b.listCities()) });
}

export function useCategories() {
  const b = useBackend();
  return useQuery<Awaited<ReturnType<typeof b.listCategories>>, AppError>({ queryKey: qk.categories, queryFn: () => run(() => b.listCategories()) });
}

export function useSearch(filters: SearchFilters) {
  const b = useBackend();
  return useQuery<Awaited<ReturnType<typeof b.searchBusinesses>>, AppError>({
    queryKey: qk.search(filters),
    queryFn: () => run(() => b.searchBusinesses(filters)),
  });
}

export function useBusiness(id: string) {
  const b = useBackend();
  return useQuery<Awaited<ReturnType<typeof b.getBusiness>>, AppError>({ queryKey: qk.business(id), queryFn: () => run(() => b.getBusiness(id)) });
}

/** Pass null until the customer has chosen a service and a day. */
export function useSlots(query: SlotQuery | null) {
  const b = useBackend();
  return useQuery<Awaited<ReturnType<typeof b.slotsOnDate>>, AppError>({
    queryKey: query ? qk.slotsFor(query) : qk.slots,
    queryFn: () => run(() => b.slotsOnDate(query as SlotQuery)),
    enabled: query !== null,
  });
}

export function useMyBookings(upcoming: boolean) {
  const b = useBackend();
  return useQuery<Awaited<ReturnType<typeof b.myBookings>>, AppError>({
    queryKey: qk.myBookingsList(upcoming),
    queryFn: () => run(() => b.myBookings(upcoming)),
  });
}

function useBookingMutation<V>(fn: (v: V) => Promise<unknown>) {
  const qc = useQueryClient();
  return useMutation<unknown, AppError, V>({
    mutationFn: (v) => run(() => fn(v)),
    // Also after a failure: a taken slot means the cached slot list is stale.
    onSettled: async () => {
      await Promise.all([qc.invalidateQueries({ queryKey: qk.slots }), qc.invalidateQueries({ queryKey: qk.myBookings })]);
    },
  });
}

/** Resolves to the new booking id. */
export function useCreateBooking() {
  const b = useBackend();
  const m = useBookingMutation<BookingInput>((input) => b.createBooking(input));
  return m as typeof m & { mutateAsync: (v: BookingInput) => Promise<string> };
}

export function useCancelBooking() {
  const b = useBackend();
  return useBookingMutation<string>((id) => b.cancelBooking(id));
}
