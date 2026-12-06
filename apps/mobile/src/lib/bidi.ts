import type { Lang } from '@/i18n';

const ARABIC = /[ؠ-يٮ-ۓݐ-ݿﭐ-﷿ﹰ-ﻼ]/;
const LATIN = /[A-Za-zÀ-ɏ]/;

/**
 * A name or other free text to be put inside a line: wrapped in isolates when it has letters of the other direction. Without them
 * iOS takes the line's direction from its first letter and moves the numbers beside the name: «ريم · 26 Jumada al-Akhirah» was
 * drawn as "Jumada al-Akhirah 26 · ريم". An isolated piece keeps its own order and has no say in the line's.
 */
export const isolateOther = (s: string, lang: Lang): string => ((lang === 'ar' ? LATIN : ARABIC).test(s) ? `\u2068${s}\u2069` : s);
