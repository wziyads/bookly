import type { MyBooking } from '@/data/types';

/**
 * A booking that already exists for this business, service and start (for example one created
 * just before the connection dropped). Starts are compared as instants; cancelled rows do not count.
 */
export function findExistingBooking(
  rows: MyBooking[],
  target: { businessId: string; serviceNameAr: string; start: string },
): MyBooking | null {
  const at = Date.parse(target.start);
  if (Number.isNaN(at)) return null;
  return rows.find((r) => r.businessId === target.businessId
    && r.serviceNameAr === target.serviceNameAr
    && Date.parse(r.start) === at
    && (r.status === 'confirmed' || r.status === 'pending_payment')) ?? null;
}
