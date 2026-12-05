import type { AppErrorCode } from '@/lib/errors';
import { useCategories, useCities } from '@/state/queries';

/**
 * Cities and categories. Each has its own loading flag, error and retry (Home shows them apart); the combined
 * `loading`, `error` and `retry` serve screens that need both lists (Filters).
 */
export function useReferenceData() {
  const cities = useCities();
  const categories = useCategories();
  const citiesError = cities.error?.code as AppErrorCode | undefined;
  const categoriesError = categories.error?.code as AppErrorCode | undefined;
  const error = (cities.error ?? categories.error)?.code as AppErrorCode | undefined;
  return {
    cities: cities.data ?? [],
    categories: categories.data ?? [],
    citiesLoading: !citiesError && cities.isPending,
    citiesError,
    retryCities: () => { void cities.refetch(); },
    categoriesLoading: !categoriesError && categories.isPending,
    categoriesError,
    retryCategories: () => { void categories.refetch(); },
    loading: !error && (cities.isPending || categories.isPending),
    error,
    retry: () => { void cities.refetch(); void categories.refetch(); },
  };
}
