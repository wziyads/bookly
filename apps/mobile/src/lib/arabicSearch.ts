/** Same rules as the database's _ar_norm: lower case, no tatweel or diacritics, أ/إ/آ→ا, ة→ه, ى→ي, single spaces. */
export function normalizeArabic(s: string): string {
  return (s ?? '')
    .toLowerCase()
    .replace(/[ً-ٰٟـ]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/\s+/g, ' ')
    .trim();
}

/** True when the normalized query is empty or appears in either name. */
export function matchesName(query: string, nameAr: string, nameEn: string): boolean {
  const q = normalizeArabic(query);
  return q === '' || normalizeArabic(nameAr).includes(q) || normalizeArabic(nameEn).includes(q);
}
