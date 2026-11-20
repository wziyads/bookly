import type { Coords } from './prayer';

/** Same coordinates as the cities seeded in supabase/migrations/0001_reference.sql. */
export const CITIES: Record<string, Coords> = {
  buraydah: { lat: 26.326, lng: 43.975 },
  unaizah: { lat: 26.084, lng: 43.9935 },
  'ar-rass': { lat: 25.8694, lng: 43.4973 },
};
