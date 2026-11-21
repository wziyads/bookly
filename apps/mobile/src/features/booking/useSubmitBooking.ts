import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState } from 'react';

import type { BookingInput, BusinessDetail, MyBooking, Service } from '@/data/types';
import { isSlotGone, toAppError, type AppErrorCode } from '@/lib/errors';
import { normalizeSaPhone } from '@/lib/phone';
import { useAuth } from '@/state/AuthProvider';
import { useBackend } from '@/state/BackendProvider';
import type { Draft } from '@/state/draft';
import { qk, useCreateBooking } from '@/state/queries';
import { useRequireAuth } from '@/state/useRequireAuth';

import { findExistingBooking } from './existingBooking';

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

/**
 * Confirm: sends a customer who is not signed in to sign in (coming back to Confirm), books once per tap,
 * and sorts failures: a gone slot goes back to Time, a lost connection retries only after checking
 * whether the booking was made after all, everything else stays on Confirm as a message.
 */
export function useSubmitBooking({ business, service, draft, onDone, onSlotGone }: {
  business: BusinessDetail;
  service: Service;
  draft: Draft;
  onDone: (bookingId: string) => void;
  onSlotGone: (code: AppErrorCode) => void;
}) {
  const backend = useBackend();
  const qc = useQueryClient();
  const create = useCreateBooking();
  const { status } = useAuth();
  const requireAuth = useRequireAuth();
  const busy = useRef(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<AppErrorCode | null>(null);
  const returnTo = `/book/${service.id}?businessId=${business.id}&step=confirm`;

  // A session that expired mid-booking is signed out by AuthProvider; send to sign-in once it has been.
  const authLost = useRef(false);
  const latest = useRef({ status, requireAuth });
  useEffect(() => {
    latest.current = { status, requireAuth };
    if (authLost.current && status !== 'ready' && status !== 'loading') {
      authLost.current = false;
      requireAuth(returnTo);
    }
  }, [status, requireAuth, returnTo]);

  const submit = useCallback(async () => {
    if (busy.current) return;
    if (status !== 'ready') {
      requireAuth(returnTo);
      return;
    }
    const input = bookingInput(service, draft);
    if (!input) return;
    const checkFirst = error === 'network';
    busy.current = true;
    setLoading(true);
    setError(null);
    try {
      if (checkFirst) {
        const rows = await qc.fetchQuery<MyBooking[]>({ queryKey: qk.myBookingsList(true), queryFn: () => backend.myBookings(true), staleTime: 0 });
        const found = findExistingBooking(rows, { businessId: business.id, serviceNameAr: service.nameAr, start: input.start });
        if (found) {
          onDone(found.id);
          return;
        }
      }
      onDone((await create.mutateAsync(input)) as string); // useCreateBooking resolves to the new id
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
            now.requireAuth(returnTo);
          }
        }
      }
    } finally {
      busy.current = false;
      setLoading(false);
    }
  }, [status, requireAuth, returnTo, service, draft, error, qc, backend, business.id, create, onDone, onSlotGone]);

  const clearError = useCallback(() => setError(null), []);
  return { submit, loading, error, clearError };
}
