import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { priceFor } from '@/data/pets';
import type { BusinessDetail, Service } from '@/data/types';
import { PetAvatar } from '@/features/pets/MyPets';
import { joinParts, sizeText, speciesText } from '@/features/pets/petText';
import { currentLang, t } from '@/i18n';
import { formatSar } from '@/lib/money';
import { useAuth } from '@/state/AuthProvider';
import { useMyPets } from '@/state/queries';
import { useRequireAuth } from '@/state/useRequireAuth';
import { space } from '@/theme/tokens';
import { Button, ErrorState, Loading, Txt } from '@/theme/ui';

import { Notice } from './parts';
import { Option } from './StaffStep';

/**
 * Step 1 at a pet clinic: which of the customer's pets the booking is for (the booker's gender plays no part), or
 * adding one, which comes back here with it chosen. With size prices, each pet shows what its visit costs.
 */
export function PetStep({ business, service, petId, onPick, onContinue }: {
  business: BusinessDetail;
  service: Service;
  petId: string | null;
  onPick: (petId: string) => void;
  onContinue: () => void;
}) {
  const lang = currentLang();
  const { status } = useAuth();
  const requireAuth = useRequireAuth();
  const pets = useMyPets(status === 'ready');
  const [tried, setTried] = useState(false);

  if (status === 'loading') return <Loading />;
  if (status !== 'ready') {
    return (
      <View style={{ gap: space.lg }}>
        <Txt muted>{t('booking.petSignIn')}</Txt>
        <Button label={t('booking.signIn')} onPress={() => requireAuth(`/book/${service.id}?businessId=${business.id}`)} />
      </View>
    );
  }
  if (pets.isPending) return <Loading />;
  if (pets.isLoadingError) return <ErrorState code={pets.error.code} onRetry={() => void pets.refetch()} />;

  const list = pets.data;
  const chosen = list.some((p) => p.id === petId);
  const next = () => {
    setTried(true);
    if (chosen) onContinue();
  };
  return (
    <View style={{ gap: space.lg }}>
      {list.length === 0 ? <Txt muted>{t('booking.noPets')}</Txt> : (
        <View style={{ gap: space.md }} accessibilityRole="radiogroup" accessibilityLabel={t('booking.steps.pet')}>
          {list.map((p) => (
            <Option
              key={p.id}
              title={p.name}
              hint={joinParts([speciesText(p.species), sizeText(p.size), service.sizePrices ? formatSar(priceFor(service, p.size), lang) : null])}
              selected={p.id === petId}
              onPress={() => onPick(p.id)}
              lead={<PetAvatar pet={p} size={40} />}
            />
          ))}
        </View>
      )}
      <Button label={t('booking.addPet')} variant="secondary" onPress={() => router.push(`/pet/new?forService=${service.id}`)} />
      {tried && !chosen && list.length > 0 ? <Notice text={t('booking.pickPet')} /> : null}
      <Button label={t('booking.continue')} onPress={next} disabled={list.length === 0} />
    </View>
  );
}
