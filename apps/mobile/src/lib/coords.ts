import { toLatinDigits } from './digits';

const PART = String.raw`(-?\d{1,3}\.\d+)\s*`;
const PAIR = new RegExp(String.raw`^\(?\s*${PART}([NS]?)\s*[,;\s]\s*${PART}([EW]?)\s*\)?$`, 'i');

/**
 * Latitude and longitude written together, as map apps copy them ("26.335, 43.98", "26.335° N, 43.98° E", "٢٦٫٣٣٥، ٤٣٫٩٨"), as
 * two plain numbers. Both need a decimal part, so "26,335" (one number with a comma) is not taken for two.
 */
export function coordPair(text: string): [string, string] | null {
  const m = PAIR.exec(toLatinDigits(text).replace(/[\u200e\u200f\u2066-\u2069°]/g, '').replace(/٫/g, '.').replace(/،/g, ',').trim());
  if (!m) return null;
  const signed = (n: string, side: string) => (/[SW]/i.test(side) && !n.startsWith('-') ? `-${n}` : n);
  const [lat, lng] = [signed(m[1], m[2]), signed(m[3], m[4])];
  return Math.abs(Number(lat)) <= 90 && Math.abs(Number(lng)) <= 180 ? [lat, lng] : null;
}

/** The pair that was pasted into a coordinate field. A change of one character is typing, which is left alone. */
export const pastedPair = (before: string, after: string): [string, string] | null => (after.length - before.length === 1 ? null : coordPair(after));
