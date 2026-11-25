import { useInfiniteQuery, useMutation, useQuery, useQueryClient, type InfiniteData } from '@tanstack/react-query';

import type {
  BizClient, BizVenueBooking, BookingsOptions, ClientPackage, SiteVisitSettings, VenueConfig,
} from '@/data/bizTypes';
import { toAppError, type AppError } from '@/lib/errors';

import { useAuth } from './AuthProvider';
import type { OwnerReview, PetRecord } from '@/data/types';

import { useBackend } from './BackendProvider';

/** Query keys for business mode. Everything about one business starts with ['biz', id]. */
export const bqk = {
  mine: ['bizMine'] as const,
  invites: ['bizInvites'] as const,
  all: (id: string) => ['biz', id] as const,
  settings: (id: string) => ['biz', id, 'settings'] as const,
  /** Upcoming bookings flagged "needs attention" across the booking window (the Calendar and a venue's calendar share it). */
  attention: (id: string, today: string, ahead: number, opts: BookingsOptions = {}) => ['biz', id, 'attention', today, ahead, opts] as const,
  services: (id: string) => ['biz', id, 'services'] as const,
  staff: (id: string) => ['biz', id, 'staff'] as const,
  rooms: (id: string) => ['biz', id, 'rooms'] as const,
  shifts: (id: string) => ['biz', id, 'shifts'] as const,
  bookings: (id: string, from: string, to: string, opts: BookingsOptions = {}) => ['biz', id, 'bookings', from, to, opts] as const,
  timeOff: (id: string, from: string, to: string) => ['biz', id, 'timeOff', from, to] as const,
  overrides: (id: string, from: string, to: string) => ['biz', id, 'overrides', from, to] as const,
  clients: (id: string, search: string) => ['biz', id, 'clients', search] as const,
  history: (id: string, phone: string) => ['biz', id, 'history', phone] as const,
  /** A venue client's hall bookings (0055). */
  venueHistory: (id: string, phone: string) => ['biz', id, 'venueHistory', phone] as const,
  petRecords: (id: string, petId: string) => ['biz', id, 'petRecords', petId] as const,
  venue: (id: string) => ['biz', id, 'venue'] as const,
  venueBookings: (id: string, from: string, to: string, cancelled: boolean) => ['biz', id, 'venueBookings', from, to, cancelled] as const,
  siteVisits: (id: string) => ['biz', id, 'siteVisits'] as const,
};

async function run<T>(f: () => Promise<T>): Promise<T> {
  try {
    return await f();
  } catch (e) {
    throw toAppError(e);
  }
}

export function useMyBusinesses() {
  const b = useBackend();
  const { status } = useAuth();
  return useQuery<Awaited<ReturnType<typeof b.biz.myBusinesses>>, AppError>({
    queryKey: bqk.mine, queryFn: () => run(() => b.biz.myBusinesses()), enabled: status === 'ready',
  });
}

export function useMyInvites() {
  const b = useBackend();
  const { status } = useAuth();
  return useQuery<Awaited<ReturnType<typeof b.biz.myInvites>>, AppError>({
    queryKey: bqk.invites, queryFn: () => run(() => b.biz.myInvites()), enabled: status === 'ready',
  });
}

export function useBizSettings(id: string) {
  const b = useBackend();
  return useQuery<Awaited<ReturnType<typeof b.biz.getSettings>>, AppError>({ queryKey: bqk.settings(id), queryFn: () => run(() => b.biz.getSettings(id)) });
}

export function useBizServices(id: string) {
  const b = useBackend();
  return useQuery<Awaited<ReturnType<typeof b.biz.listServices>>, AppError>({ queryKey: bqk.services(id), queryFn: () => run(() => b.biz.listServices(id)) });
}

export function useBizStaff(id: string) {
  const b = useBackend();
  return useQuery<Awaited<ReturnType<typeof b.biz.listStaff>>, AppError>({ queryKey: bqk.staff(id), queryFn: () => run(() => b.biz.listStaff(id)) });
}

export function useBizRooms(id: string) {
  const b = useBackend();
  return useQuery<Awaited<ReturnType<typeof b.biz.listRooms>>, AppError>({ queryKey: bqk.rooms(id), queryFn: () => run(() => b.biz.listRooms(id)) });
}

export function useBizShifts(id: string) {
  const b = useBackend();
  return useQuery<Awaited<ReturnType<typeof b.biz.listShifts>>, AppError>({ queryKey: bqk.shifts(id), queryFn: () => run(() => b.biz.listShifts(id)) });
}

export function useBizTimeOff(id: string, from: string, to: string) {
  const b = useBackend();
  return useQuery<Awaited<ReturnType<typeof b.biz.listTimeOff>>, AppError>({ queryKey: bqk.timeOff(id, from, to), queryFn: () => run(() => b.biz.listTimeOff(id, from, to)) });
}

export function useBizOverrides(id: string, fromDay: string, toDay: string) {
  const b = useBackend();
  return useQuery<Awaited<ReturnType<typeof b.biz.listOverrides>>, AppError>({ queryKey: bqk.overrides(id, fromDay, toDay), queryFn: () => run(() => b.biz.listOverrides(id, fromDay, toDay)) });
}

/** Pages of 50 clients; only owners may ask. */
export function useBizClients(id: string, search: string, enabled: boolean) {
  const b = useBackend();
  return useInfiniteQuery<BizClient[], AppError, InfiniteData<BizClient[], number>, readonly unknown[], number>({
    queryKey: bqk.clients(id, search),
    initialPageParam: 0,
    queryFn: ({ pageParam }) => run(() => b.biz.clients(id, search || undefined, pageParam)),
    getNextPageParam: (last, pages) => (last.length < 50 ? undefined : pages.length * 50),
    enabled,
    // Keep the last results on screen while a new search loads, instead of flashing a spinner on every keystroke.
    placeholderData: (previous) => previous,
  });
}

export function useClientHistory(id: string, phone: string) {
  const b = useBackend();
  return useQuery<Awaited<ReturnType<typeof b.biz.clientHistory>>, AppError>({ queryKey: bqk.history(id, phone), queryFn: () => run(() => b.biz.clientHistory(id, phone)) });
}

/** A venue client's hall bookings; only a venue's owner asks (`enabled`). */
export function useClientVenueHistory(id: string, phone: string, enabled: boolean) {
  const b = useBackend();
  return useQuery<BizVenueBooking[], AppError>({
    queryKey: bqk.venueHistory(id, phone), queryFn: () => run(() => b.biz.clientVenueHistory(id, phone)), enabled,
  });
}

/** Pass null for `range` until the screen knows which days it shows. */
export function useBizBookings(id: string, range: { from: string; to: string } | null, opts: BookingsOptions = {}) {
  const b = useBackend();
  return useQuery<Awaited<ReturnType<typeof b.biz.bookings>>, AppError>({
    queryKey: range ? bqk.bookings(id, range.from, range.to, opts) : [...bqk.all(id), 'bookings'],
    queryFn: () => run(() => b.biz.bookings(id, range!.from, range!.to, opts)),
    enabled: range !== null,
  });
}

/** A write for one business; on success everything cached for that business (and the business list) is refreshed. */
export function useBizAction<A, R>(businessId: string | null, fn: (args: A) => Promise<R>) {
  const qc = useQueryClient();
  return useMutation<R, AppError, A>({
    mutationFn: (args) => run(() => fn(args)),
    onSuccess: async () => {
      await Promise.all([
        businessId ? qc.invalidateQueries({ queryKey: bqk.all(businessId) }) : Promise.resolve(),
        qc.invalidateQueries({ queryKey: bqk.mine }),
        qc.invalidateQueries({ queryKey: bqk.invites }),
      ]);
    },
  });
}

/** Every review of the business (owner and linked staff). */
export function useBizReviews(businessId: string) {
  const b = useBackend();
  return useInfiniteQuery<OwnerReview[], AppError, InfiniteData<OwnerReview[], number>, readonly unknown[], number>({
    queryKey: [...bqk.all(businessId), 'reviews'],
    initialPageParam: 0,
    queryFn: ({ pageParam }) => run(() => b.biz.reviews(businessId, pageParam)),
    getNextPageParam: (last, pages) => (last.length < 50 ? undefined : pages.length * 50),
  });
}

/** Packages of the business, optionally for one client number. */
export function useBizPackages(businessId: string, phone?: string) {
  const b = useBackend();
  return useQuery<ClientPackage[], AppError>({ queryKey: [...bqk.all(businessId), 'packages', phone ?? 'all'], queryFn: () => run(() => b.biz.packages(businessId, phone)) });
}

/** A pet's health records as the clinic may see them (0039); a write through useBizAction reads them again. */
export function useClinicRecords(businessId: string, petId: string) {
  const b = useBackend();
  return useQuery<PetRecord[], AppError>({ queryKey: bqk.petRecords(businessId, petId), queryFn: () => run(() => b.biz.clinicPetRecords(businessId, petId)) });
}

/** A venue's whole configuration (0041); only asked for a venue. A write through useBizAction reads it again. */
export function useVenueConfig(businessId: string, enabled = true) {
  const b = useBackend();
  return useQuery<VenueConfig, AppError>({ queryKey: bqk.venue(businessId), queryFn: () => run(() => b.biz.venueConfig(businessId)), enabled });
}

/** The venue's bookings overlapping [from, to); pass null until the screen knows its range. */
export function useBizVenueBookings(businessId: string, range: { from: string; to: string } | null, includeCancelled = false) {
  const b = useBackend();
  return useQuery<BizVenueBooking[], AppError>({
    queryKey: range ? bqk.venueBookings(businessId, range.from, range.to, includeCancelled) : [...bqk.all(businessId), 'venueBookings'],
    queryFn: () => run(() => b.biz.venueBookings(businessId, range!.from, range!.to, includeCancelled)),
    enabled: range !== null,
  });
}

/** A venue's site visits as its owner set them (0043); a write through useBizAction reads them again. */
export function useSiteVisits(businessId: string, enabled = true) {
  const b = useBackend();
  return useQuery<SiteVisitSettings, AppError>({ queryKey: bqk.siteVisits(businessId), queryFn: () => run(() => b.biz.siteVisits(businessId)), enabled });
}
