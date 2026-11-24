import { router } from 'expo-router';
import { View } from 'react-native';

import type { BusinessSummary } from '@/data/types';
import { currentLang } from '@/i18n';
import { nextSlotLabel } from '@/lib/nextSlot';
import { useBrowse } from '@/state/browse';
import { useClock } from '@/state/clock';
import { useNextFreeSlots, usePhotoUrls, useReviewSummaries } from '@/state/queries';
import { Appear } from '@/theme/motion';
import { space } from '@/theme/tokens';

import { BusinessCard } from './BusinessCard';

/** Cards for a list of businesses, with covers and earliest free times fetched once for the whole list. */
export function BusinessList({ businesses }: { businesses: BusinessSummary[] }) {
  const { gender } = useBrowse();
  const now = useClock()();
  const lang = currentLang();
  const free = useNextFreeSlots(businesses.map((b) => b.id), gender);
  const ratings = useReviewSummaries(businesses.map((b) => b.id));
  const covers = usePhotoUrls(businesses.flatMap((b) => (b.coverPath ? [b.coverPath] : [])));
  return (
    <View style={{ gap: space.md }}>
      {businesses.map((b, i) => {
        const at = free.data?.[b.id];
        return (
          <Appear key={b.id} index={i}>
            <BusinessCard
              business={b}
              coverUrl={b.coverPath ? covers.data?.[b.coverPath] : null}
              nextSlot={at ? nextSlotLabel(at, now, lang) : null}
              rating={ratings.data?.[b.id] ?? null}
              onPress={() => router.push(`/business/${b.id}`)}
            />
          </Appear>
        );
      })}
    </View>
  );
}
