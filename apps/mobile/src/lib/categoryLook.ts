import type { IconName } from '@/theme/Icon';
import { categoryColors, type CategoryColors, type CategoryKey, type Colors } from '@/theme/tokens';

/** The icon that stands for a category on tiles and photo-less covers. */
export function categoryIcon(slug: string): IconName {
  if (slug === 'barber') return 'cut';
  if (slug === 'spa') return 'leaf';
  if (slug === 'pet_clinic') return 'paw';
  if (slug === 'venue') return 'venue';
  return 'sparkles';
}

/** Which color family a category uses; anything new looks like events until it gets its own. */
export function categoryKey(slug: string): CategoryKey {
  if (slug === 'barber') return 'barber';
  if (slug === 'spa') return 'spa';
  if (slug === 'pet_clinic') return 'pet';
  if (slug === 'venue') return 'venue';
  return 'event';
}

/** The soft tile background for a category. */
export function categoryTint(slug: string, c: Colors): string {
  const key = categoryKey(slug);
  return key === 'barber' ? c.tileBarber : key === 'spa' ? c.tileSpa : key === 'pet' ? c.tilePet : key === 'venue' ? c.tileVenue : c.tileEvent;
}

/** A category's colors (accent, tint and gradient) for the current scheme. */
export function categoryPalette(slug: string, isDark: boolean): CategoryColors {
  return categoryColors[isDark ? 'dark' : 'light'][categoryKey(slug)];
}
