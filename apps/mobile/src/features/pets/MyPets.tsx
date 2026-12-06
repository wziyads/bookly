import { router } from 'expo-router';
import { Image, Pressable, View } from 'react-native';

import type { Pet } from '@/data/types';
import { countText } from '@/i18n/count';
import { t } from '@/i18n';
import { riyadhDay } from '@/lib/dates';
import { useAuth } from '@/state/AuthProvider';
import { useClock } from '@/state/clock';
import { useMyPets } from '@/state/queries';
import { Icon } from '@/theme/Icon';
import { minTouch, radius, space, useTheme } from '@/theme/tokens';
import { Button, Card, Txt } from '@/theme/ui';

import { petLine } from './petText';

/** A pet's photo, or a paw on the pet tile colour. */
export function PetAvatar({ pet, size = 48 }: { pet: Pick<Pet, 'name' | 'photoUrl'>; size?: number }) {
  const { colors } = useTheme();
  if (pet.photoUrl) {
    return (
      <Image
        accessibilityIgnoresInvertColors
        accessibilityLabel={t('pets.photoOf', { name: pet.name })}
        source={{ uri: pet.photoUrl }}
        style={{ width: size, height: size, borderRadius: size / 2 }}
      />
    );
  }
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: colors.tilePet, alignItems: 'center', justifyContent: 'center' }}>
      <Icon name="paw" size={size / 2} color={colors.primary} />
    </View>
  );
}

function PetRow({ pet, today }: { pet: Pet; today: string }) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => router.push(`/pet/${pet.id}`)}
      style={({ pressed }) => ({
        minHeight: minTouch, flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.sm,
        borderRadius: radius.md, opacity: pressed ? 0.85 : 1,
      })}>
      <PetAvatar pet={pet} />
      <View style={{ flex: 1, gap: space.xs }}>
        <Txt variant="heading">{pet.name}</Txt>
        <Txt variant="small" muted>{petLine(pet, today)}</Txt>
      </View>
      <Icon name="chevron-forward" color={colors.muted} />
    </Pressable>
  );
}

/** Profile: «حيواناتي», the customer's pets (each opens its editor) and adding one. */
export function MyPets() {
  const { status } = useAuth();
  const ready = status === 'ready';
  const pets = useMyPets(ready);
  const today = riyadhDay(useClock()());
  // Only a dropped connection is offered a retry; any other failure (a project without pets yet) shows nothing.
  if (!ready || (pets.isLoadingError && pets.error.code !== 'network')) return null;
  const list = pets.data ?? [];
  return (
    <Card>
      <View accessibilityLabel={t('pets.mine')} style={{ gap: space.sm }}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', justifyContent: 'space-between', columnGap: space.sm }}>
          <Txt variant="heading" heading>{t('pets.mine')}</Txt>
          {list.length > 0 ? <Txt variant="small" muted>{countText('pets.count', list.length)}</Txt> : null}
        </View>
        {pets.isSuccess && list.length === 0 ? <Txt muted>{t('pets.none')}</Txt> : null}
        {pets.isError ? <Button label={t('common.retry')} variant="secondary" onPress={() => void pets.refetch()} /> : null}
        {list.map((p) => <PetRow key={p.id} pet={p} today={today} />)}
        {pets.isSuccess ? <Button label={t('pets.add')} variant="secondary" onPress={() => router.push('/pet/new')} /> : null}
      </View>
    </Card>
  );
}
