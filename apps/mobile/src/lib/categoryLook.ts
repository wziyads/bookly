import type { Colors } from '@/theme/tokens';
import type { IconName } from '@/theme/Icon';

/** The icon that stands for a category on tiles and photo-less covers. */
export function categoryIcon(slug: string): IconName {
  if (slug === 'barber') return 'cut';
  if (slug === 'spa') return 'leaf';
  return 'sparkles';
}

/** The soft tile background for a category. */
export function categoryTint(slug: string, c: Colors): string {
  if (slug === 'barber') return c.tileBarber;
  if (slug === 'spa') return c.tileSpa;
  return c.tileEvent;
}
