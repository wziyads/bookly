import type { Lang } from '@/i18n';

import { isolateOther } from './bidi';

// A number at the join, looking past spaces and bidi marks/isolates (phone numbers are wrapped in isolates). No
// lookbehind: older Safari (the web build) cannot parse one, and this runs when the translations load.
const DIGIT = '[0-9٠-٩۰-۹]';
const SKIP = '[\\s\u061c\u200e\u200f\u2066-\u2069]*';
const ENDS_WITH_NUMBER = new RegExp(`${DIGIT}${SKIP}$`);
const STARTS_WITH_NUMBER = new RegExp(`^${SKIP}\\+?${DIGIT}`);
const SEP = ' · ';

/**
 * In Arabic, a «·» that touches a number becomes «،»: the Arabic zero «٠» is a dot, so «١ · ٣٠ ر.س» read as «٣٠٠١».
 * A «·» between words stays. English keeps «·».
 */
export function separateNumbers(text: string, lang: Lang): string {
  if (lang !== 'ar' || !text.includes(SEP)) return text;
  return text.split(SEP).reduce((out, part) =>
    ENDS_WITH_NUMBER.test(out) || STARTS_WITH_NUMBER.test(part) ? `${out}، ${part}` : `${out}${SEP}${part}`);
}

/**
 * Short parts joined by «·», with the Arabic rule above at each join: «قطة · صغير، ٣ سنوات». A name in the other direction does
 * not disturb the parts beside it (see isolateOther).
 */
export function joinList(parts: readonly string[], lang: Lang): string {
  return separateNumbers((parts.length > 1 ? parts.map((p) => isolateOther(p, lang)) : parts).join(SEP), lang);
}
