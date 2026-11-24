import { normalizeArabic } from './arabicSearch';

/** Same rule as the database's _district_key: the normalized text without one leading «حي» word. A lone «حي» stays. */
export const districtKey = (s: string): string => normalizeArabic(s).replace(/^حي\s+/, '');
