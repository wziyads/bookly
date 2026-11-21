import type { Lang } from '@/i18n';

/** Arabic-Indic (٠-٩) and Persian (۰-۹) digits to Latin 0-9. */
export function toLatinDigits(s: string): string {
  return s.replace(/[٠-٩۰-۹]/g, (c) => {
    const n = c.charCodeAt(0);
    return String(n >= 0x06f0 ? n - 0x06f0 : n - 0x0660);
  });
}

/** Latin digits in a string to Arabic-Indic digits. */
export const toArabicDigits = (s: string): string => s.replace(/[0-9]/g, (c) => String.fromCharCode(0x0660 + Number(c)));

/** Wraps text in left-to-right isolates so a phone number keeps its order inside right-to-left text. */
export const ltrIsolate = (s: string): string => `\u2066${s}\u2069`;

/** Digits as the language writes them: Arabic-Indic for Arabic, Latin for English. */
export const localDigits = (s: string, lang: Lang): string => (lang === 'ar' ? toArabicDigits(s) : s);
