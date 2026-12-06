import { normalizeArabic } from '@/lib/arabicSearch';

/**
 * The words the database refuses in a review or a reply (0067, review_words): plain insults and obscenities, with none that an
 * ordinary salon, vet or hall review may need (كلب, حمار, وسخ, dirty, bitch ...). reviewWords.test.ts keeps this list the same
 * as the migration's.
 */
export const REVIEW_WORDS = [
  'شرموطة', 'شرموط', 'شراميط', 'عاهرة', 'عاهرات', 'قحبة', 'قحاب', 'منيوك', 'منيوكة', 'متناك', 'متناكة', 'ينيك', 'عرص', 'معرص',
  'معرصين', 'ديوث', 'كسمك', 'كسختك', 'كس امك', 'كس اختك', 'لقيط', 'خول', 'لوطي',
  'fuck', 'fucks', 'fucking', 'fuckin', 'fucked', 'fucker', 'fuckers', 'motherfucker', 'motherfuckers', 'motherfucking',
  'bastard', 'bastards', 'asshole', 'assholes', 'cunt', 'cunts', 'slut', 'sluts', 'whore', 'whores', 'retard', 'retarded',
  'wanker', 'wankers', 'twat', 'faggot', 'faggots', 'nigger', 'niggers',
] as const;

const WORDS = new Set<string>(REVIEW_WORDS.map(normalizeArabic));
const PREFIXES = ['', 'و', 'ال', 'يا', 'وال'];
const INVISIBLE = /[\u200b-\u200f\u202a-\u202e\u2060\ufeff]/g;

/**
 * As the database's _review_text_ok: whole words only (two together for a pair in the list), also with و, ال, يا or وال in front;
 * the Persian ی and ک count as ي and ك. A word inside another never matches.
 */
export function reviewTextOk(text: string | null | undefined): boolean {
  const words = normalizeArabic(text ?? '').replace(INVISIBLE, '').replace(/\u06CC/g, 'ي').replace(/\u06A9/g, 'ك')
    .split(/[^a-z0-9ء-يٱ-ۓ]+/).filter((w) => w !== '');
  const said = words.flatMap((w, i) => (i + 1 < words.length ? [w, `${w} ${words[i + 1]}`] : [w]));
  return !said.some((w) => PREFIXES.some((p) => w.startsWith(p) && WORDS.has(w.slice(p.length))));
}
