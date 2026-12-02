import type { VenueBooking } from '@/data/types';
import { makeBooking } from '@/test/bookings';

import { holdPast } from './pastPages';

const at = (day: string) => new Date(`${day}T10:00:00Z`).toISOString();
const ord = (id: string, day: string, o = {}) => makeBooking({ id, start: at(day), end: at(day), ...o });
const ven = (id: string, day: string) => ({ id, start: at(day), end: at(day) }) as VenueBooking;
const ids = (r: { id: string }[]) => r.map((x) => x.id);

test('with both lists done everything shows', () => {
  const out = holdPast({ rows: [ord('a', '2026-10-01')], more: false }, { rows: [ven('v', '2026-03-01')], more: false });
  expect(ids(out.rows)).toEqual(['a']);
  expect(ids(out.venue)).toEqual(['v']);
  expect(out.fetch).toEqual({ ordinary: false, venue: false });
});

test('a venue row older than the ordinary page is held back until more ordinary rows load', () => {
  const out = holdPast({ rows: [ord('a', '2026-10-05'), ord('b', '2026-10-01')], more: true }, { rows: [ven('v', '2026-03-01')], more: false });
  expect(ids(out.venue)).toEqual([]);
  expect(ids(out.rows)).toEqual(['a', 'b']);
  expect(out.fetch).toEqual({ ordinary: true, venue: false });
});

test('an ordinary row older than the venue page is held back; a newer one shows', () => {
  const out = holdPast({ rows: [ord('n', '2026-09-15'), ord('o', '2026-08-01')], more: false }, { rows: [ven('v', '2026-09-01')], more: true });
  expect(ids(out.rows)).toEqual(['n']);
  expect(ids(out.venue)).toEqual(['v']);
  expect(out.fetch).toEqual({ ordinary: false, venue: true });
});

test('equal cutoffs fetch both lists', () => {
  const out = holdPast({ rows: [ord('a', '2026-09-01')], more: true }, { rows: [ven('v', '2026-09-01')], more: true });
  expect(out.fetch).toEqual({ ordinary: true, venue: true });
});

test('a list with more pages but no rows has no cutoff', () => {
  const out = holdPast({ rows: [], more: true }, { rows: [ven('v', '2026-03-01')], more: false });
  expect(ids(out.venue)).toEqual(['v']);
  expect(out.fetch).toEqual({ ordinary: true, venue: false });
});

test('a group with fewer loaded people than its size is held while the ordinary list has more, and shown once it is done', () => {
  const g = (id: string, day: string) => ord(id, day, { groupId: 'g1', groupSize: 3 });
  const rows = [g('g-a', '2026-10-05'), g('g-b', '2026-10-05'), ord('z', '2026-10-01')];
  expect(ids(holdPast({ rows, more: true }, { rows: [], more: false }).rows)).toEqual(['z']);
  expect(ids(holdPast({ rows, more: false }, { rows: [], more: false }).rows)).toEqual(['g-a', 'g-b', 'z']);
  const whole = [g('g-a', '2026-10-05'), g('g-b', '2026-10-05'), g('g-c', '2026-10-05'), ord('z', '2026-10-01')];
  expect(ids(holdPast({ rows: whole, more: true }, { rows: [], more: false }).rows)).toEqual(['g-a', 'g-b', 'g-c', 'z']);
});

test('the same id on two pages comes out once', () => {
  const out = holdPast({ rows: [ord('a', '2026-10-05'), ord('b', '2026-10-04'), ord('a', '2026-10-05')], more: false }, { rows: [ven('v', '2026-10-01'), ven('v', '2026-10-01')], more: false });
  expect(ids(out.rows)).toEqual(['a', 'b']);
  expect(ids(out.venue)).toEqual(['v']);
});
