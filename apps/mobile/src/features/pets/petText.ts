import { petAge } from '@/data/pets';
import type { Pet, PetSex, PetSize, PetSpecies } from '@/data/types';
import { countText } from '@/i18n/count';
import { currentLang, t } from '@/i18n';
import { joinList } from '@/lib/separator';
import { toArabicDigits } from '@/lib/digits';

export const speciesText = (s: PetSpecies): string => t(`pets.speciesOf.${s}`);
export const sizeText = (s: PetSize): string => t(`pets.sizeOf.${s}`);
export const sexText = (s: PetSex): string => t(`pets.sexOf.${s}`);

/** "٣ سنوات و٨ أشهر", "شهران", "أقل من شهر"; null without a birth date. */
export function ageText(birthDate: string | null, today: string): string | null {
  const age = petAge(birthDate, today);
  if (!age) return null;
  const { years, months } = age;
  if (years === 0 && months === 0) return t('pets.newborn');
  if (years === 0) return countText('pets.months', months);
  if (months === 0) return countText('pets.years', years);
  return t('pets.yearsAndMonths', { years: countText('pets.years', years), months: countText('pets.months', months) });
}

/** The parts of a short description joined by the list separator: "قطة · صغير، ٣ سنوات" (see joinList). */
export const joinParts = (parts: (string | null | undefined | false)[]): string =>
  joinList(parts.filter((x): x is string => Boolean(x)), currentLang());

/** A pet in one line: kind, size and (with `today`) its age. */
export const petLine = (p: Pick<Pet, 'species' | 'size' | 'birthDate'>, today?: string): string =>
  joinParts([speciesText(p.species), sizeText(p.size), today ? ageText(p.birthDate, today) : null]);

/** A booked pet as the clinic sees it on a card: "قطة · شيرازي · صغير" (what is known of it). */
export const petBasics = (p: { species: PetSpecies; breed: string | null; size: PetSize | null }): string =>
  joinParts([speciesText(p.species), p.breed, p.size ? sizeText(p.size) : null]);

/** A decimal as the language writes it: "٤٫٢" in Arabic, "4.2" in English. */
export const localDecimal = (n: number): string => (currentLang() === 'ar' ? toArabicDigits(String(n)).replace('.', '٫') : String(n));
