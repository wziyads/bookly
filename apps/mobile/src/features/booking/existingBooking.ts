import type { MyBooking } from '@/data/types';

/** People are told apart the way the database does it: trimmed, ignoring case. */
const samePerson = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/**
 * A booking that already exists for this business, service, start and person (for example one created
 * just before the connection dropped). Starts are compared as instants; cancelled rows do not count.
 * A booking for someone else at the same time is not this one, nor is a person of a group booking.
 */
export function findExistingBooking(
  rows: MyBooking[],
  target: { businessId: string; serviceNameAr: string; start: string; forSelf: boolean; personName: string },
): MyBooking | null {
  const at = Date.parse(target.start);
  if (Number.isNaN(at)) return null;
  return rows.find((r) => r.businessId === target.businessId
    && !r.groupId
    && r.serviceNameAr === target.serviceNameAr
    && Date.parse(r.start) === at
    && (r.status === 'confirmed' || r.status === 'pending_payment')
    && r.forSelf === target.forSelf
    && (target.forSelf || samePerson(r.personName, target.personName))) ?? null;
}
