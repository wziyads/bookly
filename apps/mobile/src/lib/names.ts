import type { Lang } from '@/i18n';

/** English when the language is English and an English name exists; otherwise the Arabic name. */
export function localName(ar: string, en: string, lang: Lang): string {
  return lang === 'en' && en.trim() !== '' ? en : ar;
}

/** The longest name the database accepts, in characters. */
export const NAME_MAX = 80;

const COMPOUND = new Set(['عبد', 'أبو', 'ابو', 'أم', 'ام', 'بن']);
/** The public first name: the first word, or the first two for a compound name (عبد الرحمن، أبو بكر). */
export function firstName(full: string): string {
  const w = (full ?? '').trim().split(/\s+/).filter(Boolean);
  if (w.length === 0) return '';
  return COMPOUND.has(w[0]) && w[1] ? `${w[0]} ${w[1]}` : w[0];
}

/** Words between a first name and the next one. */
const BETWEEN = new Set(['بن', 'بنت', 'ابن', 'آل', 'ال']);
/**
 * The first letters of the first name and the next one. The ال of a family name is skipped (محمد الحربي: م ح). A space keeps two
 * Arabic letters from joining into what looks like a word.
 */
export function initials(full: string): string {
  const first = firstName(full);
  const rest = (full ?? '').trim().split(/\s+/).slice(first.split(' ').length);
  const next = rest.find((w) => !BETWEEN.has(w))?.replace(/^ال(?=..)/, '') ?? '';
  const letters = [first, next].map((w) => Array.from(w)[0] ?? '').filter(Boolean);
  return letters.join(letters.some((c) => /\p{Script=Arabic}/u.test(c)) ? ' ' : '');
}
