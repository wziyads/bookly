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
