import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState } from 'react';

import type { BookingInput, BusinessDetail, Service } from '@/data/types';
import { isSlotGone, toAppError, type AppErrorCode } from '@/lib/errors';
import { normalizeSaPhone } from '@/lib/phone';
import { useAuth } from '@/state/AuthProvider';
import { useBackend } from '@/state/BackendProvider';
import { clearAttempt, getAttempt, setAttempt, type Draft } from '@/state/draft';
import { myBookingsQuery, qk, useCreateBooking } from '@/state/queries';
import { useRequireAuth } from '@/state/useRequireAuth';

import { findExistingBooking } from './existingBooking';
import type { SummaryData } from './Summary';

export function bookingInput(service: Service, d: Draft): BookingInput | null {
  if (!d.slot) return null;
  const input: BookingInput = { serviceId: service.id, start: d.slot.start };
  if (d.staffId !== 'any') input.staffId = d.staffId;
  if (d.who === 'guest') {
    if (!d.guest.gender) return null;
    const phone = d.guest.phone.trim() ? normalizeSaPhone(d.guest.phone) : null;
    input.guest = { name: d.guest.name.trim(), gender: d.guest.gender, ...(phone ? { phone } : null) };
  }
  const notes = d.notes.trim();
  if (notes) input.notes = notes;
  return input;
}

/** `earlier` is true when a lost earlier request turned out to be booked, for another time than the one now chosen. */
export type OnDone = (bookingId: string, summary: SummaryData, earlier: boolean) => void;

/**
 * Confirm: sends a customer who is not signed in to sign in (coming back to Confirm), books once per tap,
 * and sorts failures. A gone slot goes back to Time. A lost connection leaves an "unconfirmed attempt",
 * and the next press first checks whether that booking was made after all. Everything else stays on
 * Confirm as a message.
 */
export function useSubmitBooking({ business, service, draft, summary, onDone, onSlotGone }: {
  business: BusinessDetail;
  service: Service;
  draft: Draft;
  summary: SummaryData | null;
  onDone: OnDone;
  onSlotGone: (code: AppErrorCode) => void;
}) {
  const backend = useBackend();
  const qc = useQueryClient();
  const create = useCreateBooking();
  const { status } = useAuth();
  const requireAuth = useRequireAuth();
  const busy = useRef(false);
  const [loading, setLoading] = useState(false);
  const [waiting, setWaiting] = useState(false); // pressed while the session was still being read
  const [error, setError] = useState<AppErrorCode | null>(null);
  const returnTo = `/book/${service.id}?businessId=${business.id}&step=confirm`;

  // A session that expired mid-booking is signed out by AuthProvider; send to sign-in once it has been.
  const authLost = useRef(false);
  const latest = useRef({ status, requireAuth });
  useEffect(() => {
    latest.current = { status, requireAuth };
    if (authLost.current && status !== 'ready' && status !== 'loading') {
      authLost.current = false;
      requireAuth(returnTo, { replace: true });
    }
  }, [status, requireAuth, returnTo]);

  const submit = useCallback(async () => {
    if (busy.current) return;
    if (status === 'loading') {
      setWaiting(true);
      return;
    }
    setWaiting(false);
    if (status !== 'ready') {
      // Replace, so no stale copy of this screen is left under the sign-in detour.
      requireAuth(returnTo, { replace: true });
      return;
    }
    const input = bookingInput(service, draft);
    if (!input || !summary || !draft.slot) return;
    const slotEnd = draft.slot.end;
    busy.current = true;
    setLoading(true);
    setError(null);
    try {
      const attempt = getAttempt(service.id);
      if (attempt) {
        const rows = await qc.fetchQuery({ ...myBookingsQuery(backend, true), staleTime: 0 });
        const found = findExistingBooking(rows, { businessId: business.id, serviceNameAr: service.nameAr, start: attempt.start });
        if (found) {
          void qc.invalidateQueries({ queryKey: qk.slots });
          void qc.invalidateQueries({ queryKey: qk.myBookings });
          const earlier = Date.parse(attempt.start) !== Date.parse(input.start);
          const slot = { start: attempt.start, end: attempt.end, staffIds: [] };
          onDone(found.id, { ...summary, slot, person: attempt.person, staff: attempt.staff }, earlier);
          return;
        }
        clearAttempt(service.id);
      }
      try {
        onDone(await create.mutateAsync(input), summary, false);
      } catch (e) {
        // The request may have reached the server; remember it so the next press checks first.
        if (toAppError(e).code === 'network') {
          setAttempt(service.id, { start: input.start, end: slotEnd, person: summary.person, staff: summary.staff });
        }
        throw e;
      }
    } catch (e) {
      const code = toAppError(e).code;
      if (isSlotGone(code)) {
        void qc.invalidateQueries({ queryKey: qk.slots });
        onSlotGone(code);
      } else {
        setError(code);
        if (code === 'auth_required') {
          authLost.current = true;
          const now = latest.current;
          if (now.status !== 'ready' && now.status !== 'loading') {
            authLost.current = false;
            now.requireAuth(returnTo, { replace: true });
          }
        }
      }
    } finally {
      busy.current = false;
      setLoading(false);
    }
  }, [status, requireAuth, returnTo, service, draft, summary, qc, backend, business.id, create, onDone, onSlotGone]);

  const clearError = useCallback(() => setError(null), []);
  return { submit, loading: loading || (waiting && status === 'loading'), error, clearError };
}
