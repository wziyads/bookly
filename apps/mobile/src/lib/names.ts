import type { Lang } from '@/i18n';

/** English when the language is English and an English name exists; otherwise the Arabic name. */
export function localName(ar: string, en: string, lang: Lang): string {
  return lang === 'en' && en.trim() !== '' ? en : ar;
}

/** The longest name the database accepts, in characters. */
export const NAME_MAX = 80;
