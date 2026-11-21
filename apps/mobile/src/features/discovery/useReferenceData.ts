import type { AppErrorCode } from '@/lib/errors';
import { useCategories, useCities } from '@/state/queries';

/** Cities and categories together: one loading flag, one error, one retry. */
export function useReferenceData() {
  const cities = useCities();
  const categories = useCategories();
  const error = (cities.error ?? categories.error)?.code as AppErrorCode | undefined;
  return {
    cities: cities.data ?? [],
    categories: categories.data ?? [],
    loading: !error && (cities.isPending || categories.isPending),
    error,
    retry: () => { void cities.refetch(); void categories.refetch(); },
  };
}
