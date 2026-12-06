import { useInfiniteQuery, type InfiniteData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { MY_BOOKINGS_PAGE, type Backend } from '@/data/backend';
import type {
  BookingInput, BusinessReportReason, BusinessSummary, DistrictOption, Gender, GroupBookingInput, GroupQuery, MyBooking, MyPackage, MyReview, MyWaiting, Pet, PetRecord, Review, ReviewReportReason, ReviewSummary, SearchFilters, SlotQuery,
  VenueAvailabilityRow, VenueBooking, VenueBookingInput, VenueDetails, VenueTerms,
} from '@/data/types';
import { toAppError, type AppError } from '@/lib/errors';

import { useBackend } from './BackendProvider';

export const qk = {
  cities: ['cities'] as const,
  categories: ['categories'] as const,
  /** Prefix of every search query. */
  searchAll: ['search'] as const,
  search: (f: SearchFilters) => ['search', f] as const,
  searchPages: (f: SearchFilters) => ['search', 'pages', f] as const,
  districts: (cityId: string | null) => ['districts', cityId] as const,
  business: (id: string) => ['business', id] as const,
  /** Prefix of every slots query; invalidate this after a booking change. */
  slots: ['slots'] as const,
  slotsFor: (q: SlotQuery) => ['slots', q] as const,
  groupSlotsFor: (q: GroupQuery) => ['slots', 'group', q] as const,
  /** Prefix of every my-bookings query. */
  myBookings: ['myBookings'] as const,
  myBookingsList: (upcoming: boolean) => ['myBookings', upcoming] as const,
  /** The past list, paged; under the my-bookings prefix like the rest. */
  myPastBookings: ['myBookings', 'pastPages'] as const,
  photoUrls: (paths: string[]) => ['photoUrls', paths] as const,
  nextFreeAll: ['nextFree'] as const,
  reviewsAll: ['reviews'] as const,
  businessReviews: (id: string) => ['reviews', 'business', id] as const,
  reviewSummaries: (ids: string[]) => ['reviews', 'summaries', ids] as const,
  reviewable: ['reviews', 'reviewable'] as const,
  myReview: (bookingId: string) => ['reviews', 'mine', bookingId] as const,
  nextFree: (gender: string, ids: string[]) => ['nextFree', gender, ids] as const,
  pets: ['pets'] as const,
  petRecords: (petId: string) => ['petRecords', petId] as const,
  venue: (id: string) => ['venue', id] as const,
  /** Under the slots prefix: a booking change makes it stale like any other free times. */
  venueAvailability: (id: string, day: string) => ['slots', 'venue', id, day] as const,
  /** Under the slots prefix: a booking change makes whether a day is full stale like the free times. */
  dayFull: (q: SlotQuery) => ['slots', 'full', q] as const,
  /** The days the customer waits for; under the my-bookings prefix, so every booking change refreshes it too. */
  myWaiting: ['myBookings', 'waiting'] as const,
  /** Under the my-bookings prefix, so every booking change refreshes it too. */
  myVenueBookings: (upcoming: boolean) => ['myBookings', 'venue', upcoming] as const,
  myPastVenueBookings: ['myBookings', 'venue', 'pastPages'] as const,
  venueTerms: (id: string) => ['venueTerms', id] as const,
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

/** A city's districts for the filter sheet; nothing is asked until a city is chosen. */
export function useDistricts(cityId: string | null) {
  const b = useBackend();
  return useQuery<DistrictOption[], AppError>({
    queryKey: qk.districts(cityId),
    queryFn: () => run(() => b.searchDistricts(cityId as string)),
    enabled: cityId !== null,
  });
}

/** Pass null while the filters are not ready to search (for example a day without a gender). */
export function useSearch(filters: SearchFilters | null) {
  const b = useBackend();
  return useQuery<Awaited<ReturnType<typeof b.searchBusinesses>>, AppError>({
    queryKey: filters ? qk.search(filters) : qk.searchAll,
    queryFn: () => run(() => b.searchBusinesses(filters as SearchFilters)),
    enabled: filters !== null,
  });
}

export const SEARCH_PAGE_SIZE = 20;

/** Accumulating pages of 20 for the Search screen; limit and offset in filters are ignored. */
export function useSearchPages(filters: SearchFilters | null) {
  const b = useBackend();
  const base = filters ?? {};
  return useInfiniteQuery<BusinessSummary[], AppError, InfiniteData<BusinessSummary[], number>, readonly unknown[], number>({
    queryKey: qk.searchPages(base),
    initialPageParam: 0,
    queryFn: ({ pageParam }) => run(() => b.searchBusinesses({ ...base, limit: SEARCH_PAGE_SIZE, offset: pageParam })),
    getNextPageParam: (last, pages) => (last.length < SEARCH_PAGE_SIZE ? undefined : pages.length * SEARCH_PAGE_SIZE),
    enabled: filters !== null,
    // Keep the current results on screen while a changed search loads, instead of a spinner after every pause in typing.
    placeholderData: (previous) => previous,
  });
}

export function useBusiness(id: string) {
  const b = useBackend();
  return useQuery<Awaited<ReturnType<typeof b.getBusiness>>, AppError>({ queryKey: qk.business(id), queryFn: () => run(() => b.getBusiness(id)) });
}

/** The slots query for a day, shared by the hook and by callers that fetch it imperatively. */
export const slotsQuery = (b: Backend, q: SlotQuery) => ({
  queryKey: qk.slotsFor(q),
  queryFn: () => run(() => b.slotsOnDate(q)),
});

/** The group start times query for a day, shared the same way. */
export const groupSlotsQuery = (b: Backend, q: GroupQuery) => ({
  queryKey: qk.groupSlotsFor(q),
  queryFn: () => run(() => b.groupSlots(q)),
});

/** Pass null until the customer has chosen a service and a day. */
export function useSlots(query: SlotQuery | null) {
  const b = useBackend();
  return useQuery<Awaited<ReturnType<typeof b.slotsOnDate>>, AppError>({
    ...(query ? slotsQuery(b, query) : { queryKey: qk.slots, queryFn: () => run(() => b.slotsOnDate(query as unknown as SlotQuery)) }),
    enabled: query !== null,
  });
}

/** A group's start times on a day; pass null until every person, the arrangement and the day are chosen. */
export function useGroupSlots(query: GroupQuery | null) {
  const b = useBackend();
  return useQuery<string[], AppError>({
    ...(query ? groupSlotsQuery(b, query) : { queryKey: qk.slots, queryFn: () => run(() => b.groupSlots(query as unknown as GroupQuery)) }),
    enabled: query !== null,
  });
}

/** The my-bookings query, shared by the hook and by callers that fetch it imperatively. */
export const myBookingsQuery = (b: Backend, upcoming: boolean) => ({
  queryKey: qk.myBookingsList(upcoming),
  queryFn: () => run(() => b.myBookings(upcoming)),
});

export function useMyBookings(upcoming: boolean) {
  const b = useBackend();
  return useQuery<MyBooking[], AppError>(myBookingsQuery(b, upcoming));
}

/** Past bookings, `MY_BOOKINGS_PAGE` at a time (the page param is the offset). */
export function useMyPastBookings() {
  const b = useBackend();
  return useInfiniteQuery<MyBooking[], AppError, InfiniteData<MyBooking[], number>, readonly unknown[], number>({
    queryKey: qk.myPastBookings,
    initialPageParam: 0,
    queryFn: ({ pageParam }) => run(() => b.myBookings(false, pageParam)),
    getNextPageParam: (last, pages) => (last.length < MY_BOOKINGS_PAGE ? undefined : pages.length * MY_BOOKINGS_PAGE),
  });
}

function useBookingMutation<V, R>(fn: (v: V) => Promise<R>) {
  const qc = useQueryClient();
  return useMutation<R, AppError, V>({
    mutationFn: (v) => run(() => fn(v)),
    // Also after a failure: a taken slot means the cached slot list is stale.
    onSettled: async () => {
      // Search too: "available today" depends on the slots this change just took or freed.
      await Promise.all([
        qc.invalidateQueries({ queryKey: qk.slots }),
        qc.invalidateQueries({ queryKey: qk.myBookings }),
        qc.invalidateQueries({ queryKey: qk.searchAll }),
        qc.invalidateQueries({ queryKey: qk.nextFreeAll }),
      ]);
    },
  });
}

/** Resolves to the new booking id. */
export function useCreateBooking() {
  const b = useBackend();
  return useBookingMutation<BookingInput, string>((input) => b.createBooking(input));
}

/** Resolves to the new group's id. */
export function useCreateGroupBooking() {
  const b = useBackend();
  return useBookingMutation<GroupBookingInput, string>((input) => b.createGroupBooking(input));
}

export function useCancelBooking() {
  const b = useBackend();
  return useBookingMutation<string, void>((id) => b.cancelBooking(id));
}

/** Viewable URLs for photo paths; signed URLs last an hour, so they are reused for 50 minutes. */
export function usePhotoUrls(paths: string[]) {
  const b = useBackend();
  return useQuery<Record<string, string>, AppError>({
    queryKey: qk.photoUrls(paths),
    queryFn: () => run(() => b.photoUrls(paths)),
    enabled: paths.length > 0,
    staleTime: 50 * 60_000,
  });
}

/** Earliest free start per business for the browsing gender; nothing until a gender is chosen. Refreshed every minute. */
export function useNextFreeSlots(ids: string[], gender: Gender | null) {
  const b = useBackend();
  return useQuery<Record<string, string>, AppError>({
    queryKey: qk.nextFree(gender ?? '', ids),
    queryFn: () => run(() => b.nextFreeSlots(ids, gender as Gender)),
    enabled: gender !== null && ids.length > 0,
    staleTime: 60_000,
    // Home is a tab that stays mounted: without this a time already past would stay on the card.
    refetchInterval: 60_000,
  });
}

const REVIEW_PAGE = 20;
/** Visible reviews of a business, 20 at a time. */
export function useBusinessReviews(businessId: string) {
  const b = useBackend();
  return useInfiniteQuery<Review[], AppError, InfiniteData<Review[], number>, readonly unknown[], number>({
    queryKey: qk.businessReviews(businessId),
    initialPageParam: 0,
    queryFn: ({ pageParam }) => run(() => b.businessReviews(businessId, pageParam)),
    getNextPageParam: (last, pages) => (last.length < REVIEW_PAGE ? undefined : pages.length * REVIEW_PAGE),
  });
}

/** Average and count per business, fetched once for a whole list (like the earliest free times). */
export function useReviewSummaries(ids: string[]) {
  const b = useBackend();
  return useQuery<Record<string, ReviewSummary>, AppError>({
    queryKey: qk.reviewSummaries(ids),
    queryFn: () => run(() => b.reviewSummaries(ids)),
    enabled: ids.length > 0,
    staleTime: 5 * 60_000,
  });
}

export function useReviewableBookings(enabled: boolean) {
  const b = useBackend();
  return useQuery<string[], AppError>({ queryKey: qk.reviewable, queryFn: () => run(() => b.reviewableBookings()), enabled });
}

export function useSubmitReview() {
  const b = useBackend();
  const qc = useQueryClient();
  return useMutation<void, AppError, { bookingId: string; rating: number; body: string }>({
    mutationFn: (v) => run(() => b.submitReview(v.bookingId, v.rating, v.body)),
    onSuccess: async () => { await qc.invalidateQueries({ queryKey: qk.reviewsAll }); },
  });
}

/** The signed-in person's own review of a booking, or null. */
export function useMyReview(bookingId: string, enabled: boolean) {
  const b = useBackend();
  return useQuery<MyReview | null, AppError>({ queryKey: qk.myReview(bookingId), queryFn: () => run(() => b.myReview(bookingId)), enabled });
}

export function useReportReview() {
  const b = useBackend();
  return useMutation<void, AppError, { reviewId: string; reason: ReviewReportReason }>({ mutationFn: (v) => run(() => b.reportReview(v.reviewId, v.reason)) });
}

export function useReportBusiness() {
  const b = useBackend();
  return useMutation<void, AppError, { businessId: string; reason: BusinessReportReason }>({ mutationFn: (v) => run(() => b.reportBusiness(v.businessId, v.reason)) });
}

/** Deleting refreshes everything about reviews: the business's list, its summaries, the bookings that can be rated. */
export function useDeleteMyReview() {
  const b = useBackend();
  const qc = useQueryClient();
  return useMutation<void, AppError, string>({
    mutationFn: (reviewId) => run(() => b.deleteMyReview(reviewId)),
    onSuccess: async () => { await qc.invalidateQueries({ queryKey: qk.reviewsAll }); },
  });
}

/** The signed-in person's open packages. */
export function useMyPackages(enabled: boolean) {
  const b = useBackend();
  return useQuery<MyPackage[], AppError>({ queryKey: ['myPackages'], queryFn: () => run(() => b.myPackages()), enabled });
}

/** The signed-in person's pets (with signed photo URLs, reused for 50 minutes like other photos). */
export function useMyPets(enabled: boolean) {
  const b = useBackend();
  return useQuery<Pet[], AppError>({ queryKey: qk.pets, queryFn: () => run(() => b.listPets()), enabled, staleTime: 50 * 60_000 });
}

/** A change to the person's pets; the list is read again after it, and their bookings too (a deleted pet leaves them). */
export function usePetAction<V, R>(fn: (v: V) => Promise<R>) {
  const qc = useQueryClient();
  return useMutation<R, AppError, V>({
    mutationFn: (v) => run(() => fn(v)),
    onSettled: async () => {
      await Promise.all([qc.invalidateQueries({ queryKey: qk.pets }), qc.invalidateQueries({ queryKey: qk.myBookings })]);
    },
  });
}

/** The health records of one of the person's pets (0039). */
export function usePetRecords(petId: string, enabled: boolean) {
  const b = useBackend();
  return useQuery<PetRecord[], AppError>({ queryKey: qk.petRecords(petId), queryFn: () => run(() => b.petRecords(petId)), enabled });
}

/** A change to one pet's records; its list is read again after it. */
export function usePetRecordAction<V, R>(petId: string, fn: (v: V) => Promise<R>) {
  const qc = useQueryClient();
  return useMutation<R, AppError, V>({
    mutationFn: (v) => run(() => fn(v)),
    onSettled: async () => { await qc.invalidateQueries({ queryKey: qk.petRecords(petId) }); },
  });
}

/** A venue's sections, sessions, add-ons and current terms (0041); only asked for a venue. */
export function useVenue(businessId: string, enabled = true) {
  const b = useBackend();
  return useQuery<VenueDetails, AppError>({ queryKey: qk.venue(businessId), queryFn: () => run(() => b.getVenue(businessId)), enabled });
}

/** Each session's sections on a day, with that day's price and whether free; pass null until a day is chosen. */
export function useVenueAvailability(businessId: string, day: string | null) {
  const b = useBackend();
  return useQuery<VenueAvailabilityRow[], AppError>({
    queryKey: day ? qk.venueAvailability(businessId, day) : qk.slots,
    queryFn: () => run(() => b.venueAvailability(businessId, day as string)),
    enabled: day !== null,
  });
}

/** One version of a venue's terms by its id (a version never changes); null when it cannot be read. */
export function useVenueTermsVersion(termsId: string | null) {
  const b = useBackend();
  return useQuery<VenueTerms | null, AppError>({
    queryKey: qk.venueTerms(termsId ?? ''), queryFn: () => run(() => b.venueTerms(termsId as string)), enabled: termsId !== null,
    staleTime: Infinity,
  });
}

/** The my-venue-bookings query, shared by the hook and by callers that fetch it imperatively. */
export const myVenueBookingsQuery = (b: Backend, upcoming: boolean) => ({
  queryKey: qk.myVenueBookings(upcoming),
  queryFn: () => run(() => b.myVenueBookings(upcoming)),
});

export function useMyVenueBookings(upcoming: boolean, enabled = true) {
  const b = useBackend();
  return useQuery<VenueBooking[], AppError>({ ...myVenueBookingsQuery(b, upcoming), enabled });
}

export function useMyPastVenueBookings(enabled = true) {
  const b = useBackend();
  return useInfiniteQuery<VenueBooking[], AppError, InfiniteData<VenueBooking[], number>, readonly unknown[], number>({
    queryKey: qk.myPastVenueBookings,
    initialPageParam: 0,
    queryFn: ({ pageParam }) => run(() => b.myVenueBookings(false, pageParam)),
    getNextPageParam: (last, pages) => (last.length < MY_BOOKINGS_PAGE ? undefined : pages.length * MY_BOOKINGS_PAGE),
    enabled,
  });
}

/** Resolves to the new venue booking's id. */
export function useCreateVenueBooking() {
  const b = useBackend();
  return useBookingMutation<VenueBookingInput, string>((input) => b.createVenueBooking(input));
}

export function useCancelVenueBooking() {
  const b = useBackend();
  return useBookingMutation<string, void>((id) => b.cancelVenueBooking(id));
}

/** Whether a day is full (0069). Only asked when `enabled`; a failure is the caller's to ignore: it is an extra. */
export function useDayIsFull(query: SlotQuery | null, enabled: boolean) {
  const b = useBackend();
  return useQuery<boolean, AppError>({
    queryKey: query ? qk.dayFull(query) : qk.slots,
    queryFn: () => run(() => b.dayIsFull(query as SlotQuery)),
    enabled: enabled && query !== null,
  });
}

/** The signed-in customer's waiting days; nothing is asked unless `enabled` (the gate is on and they are signed in). */
export function useMyWaiting(enabled: boolean) {
  const b = useBackend();
  return useQuery<MyWaiting[], AppError>({ queryKey: qk.myWaiting, queryFn: () => run(() => b.myWaiting()), enabled });
}

/** Resolves to the request's id. Also after a failure: `times_open` means the cached times are stale. */
export function useWaitForDay() {
  const b = useBackend();
  const qc = useQueryClient();
  return useMutation<string, AppError, SlotQuery & { forSelf: boolean }>({
    mutationFn: (q) => run(() => b.waitForDay(q)),
    onSettled: async () => {
      await Promise.all([qc.invalidateQueries({ queryKey: qk.myWaiting }), qc.invalidateQueries({ queryKey: qk.slots })]);
    },
  });
}

export function useStopWaiting() {
  const b = useBackend();
  const qc = useQueryClient();
  return useMutation<void, AppError, string>({
    mutationFn: (id) => run(() => b.stopWaiting(id)),
    onSettled: () => qc.invalidateQueries({ queryKey: qk.myWaiting }),
  });
}
