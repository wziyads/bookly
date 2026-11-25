import type { BookingStatus, MyBooking } from '@/data/types';

/** A list item of My Bookings: a single booking, or every person of a group (by start) as one. */
export type BookingItem = { kind: 'single'; booking: MyBooking } | { kind: 'group'; rows: MyBooking[] };

/** Each group's people as one item, at the place of its first row in the list. */
export function byGroup(rows: MyBooking[]): BookingItem[] {
  const items: BookingItem[] = [];
  const groups = new Map<string, MyBooking[]>();
  for (const r of rows) {
    if (!r.groupId) {
      items.push({ kind: 'single', booking: r });
      continue;
    }
    const people = groups.get(r.groupId);
    if (people) people.push(r);
    else {
      const fresh = [r];
      groups.set(r.groupId, fresh);
      items.push({ kind: 'group', rows: fresh });
    }
  }
  for (const people of groups.values()) people.sort((a, b) => Date.parse(a.start) - Date.parse(b.start) || a.id.localeCompare(b.id));
  return items;
}

export const itemKey = (item: BookingItem): string => (item.kind === 'single' ? item.booking.id : `group-${item.rows[0].groupId}`);

/** A group's last start: its time has passed only from then (until then someone is still to come). */
export const lastStart = (rows: MyBooking[]): string =>
  rows.reduce((at, b) => (Date.parse(b.start) > Date.parse(at) ? b.start : at), rows[0].start);

/** A group's state: confirmed while anyone is still to come, otherwise its first person's. */
export const groupStatus = (rows: MyBooking[], statusOf: (b: MyBooking) => BookingStatus = (b) => b.status): BookingStatus =>
  rows.some((b) => statusOf(b) === 'confirmed') ? 'confirmed' : statusOf(rows[0]);
