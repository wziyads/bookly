import type { Lang } from '@/i18n';

// A number at the join, looking past spaces and bidi marks/isolates (phone numbers are wrapped in isolates).
const DIGIT = '[0-9٠-٩۰-۹]';
const SKIP = '[\\s؜‎‏⁦-⁩]*';
const TOUCHES_NUMBER = new RegExp(`(?<=${DIGIT}${SKIP}) · | · (?=${SKIP}\\+?${DIGIT})`, 'g');

/**
 * In Arabic, a «·» that touches a number becomes «،»: the Arabic zero «٠» is a dot, so «١ · ٣٠ ر.س» read as «٣٠٠١».
 * A «·» between words stays. English keeps «·».
 */
export function separateNumbers(text: string, lang: Lang): string {
  return lang === 'ar' ? text.replace(TOUCHES_NUMBER, '، ') : text;
}

/** Short parts joined by «·», with the Arabic rule above at each join: «قطة · صغير، ٣ سنوات». */
export function joinList(parts: readonly string[], lang: Lang): string {
  return separateNumbers(parts.join(' · '), lang);
}
