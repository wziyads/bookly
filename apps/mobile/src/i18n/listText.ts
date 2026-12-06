import { isolateOther } from '@/lib/bidi';

import { currentLang } from './index';

/** Words in a row, with the language's own comma; empty parts are left out: «قسم الرجال، قسم النساء», "Men's section, Women's section". */
export function listText(parts: readonly (string | null | undefined)[]): string {
  const lang = currentLang();
  return parts.filter((p): p is string => Boolean(p)).map((p) => isolateOther(p, lang)).join(lang === 'ar' ? '، ' : ', ');
}
