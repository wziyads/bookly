import { normalizeArabic } from '@/lib/arabicSearch';

/**
 * The words the database refuses in a review or a reply (0067, review_words): plain insults and obscenities, with none that an
 * ordinary salon, vet or hall review may need (كلب, حمار, وسخ, dirty, bitch ...). reviewWords.test.ts keeps this list the same
 * as the migration's.
 */
export const REVIEW_WORDS = [
  'شرموطة', 'شرموط', 'عاهرة', 'قحبة', 'منيوك', 'متناك', 'ينيك', 'عرص', 'معرص', 'ديوث', 'كسمك', 'كسختك', 'لقيط', 'خول', 'لوطي',
  'fuck', 'fucking', 'fucked', 'fucker', 'motherfucker', 'bastard', 'asshole', 'cunt', 'slut', 'whore', 'retard', 'retarded',
  'wanker', 'twat', 'faggot', 'nigger',
] as const;

const WORDS = new Set(REVIEW_WORDS.map(normalizeArabic));
const PREFIXES = ['', 'و', 'ال', 'يا', 'وال'];
const INVISIBLE = /[\u200b-\u200f\u202a-\u202e\u2060\ufeff]/g;

/** As the database's _review_text_ok: whole words only, also with و, ال, يا or وال in front; a word inside another never matches. */
export function reviewTextOk(text: string | null | undefined): boolean {
  const words = normalizeArabic(text ?? '').replace(INVISIBLE, '').split(/[^a-z0-9ء-يٱ-ۓ]+/);
  return !words.some((w) => w !== '' && PREFIXES.some((p) => w.startsWith(p) && WORDS.has(w.slice(p.length))));
}
