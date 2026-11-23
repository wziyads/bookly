import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';

import type { VenueAddon } from '@/data/types';
import { VENUE_LIMITS } from '@/data/venue';
import { currentLang, t } from '@/i18n';
import { errorText } from '@/i18n/errorText';
import { localDigits } from '@/lib/digits';
import { useFormErrors } from '@/lib/useFormErrors';
import { useBackend } from '@/state/BackendProvider';
import { useBizAction, useVenueConfig } from '@/state/bizQueries';
import { Banner } from '@/theme/Banner';
import { Toggle } from '@/theme/Toggle';
import { useTheme } from '@/theme/tokens';
import { Button, ErrorState, Field, Loading, Screen, Txt } from '@/theme/ui';

import { useBiz } from '../BizGate';
import { parsePrice } from '../editors/numbers';

/** Route /biz/venue-addon/[id] ('new' adds one): an add-on's names, price, per booking or per guest, and whether it is offered. */
export function VenueAddonEditor() {
  const { business } = useBiz();
  const { id } = useLocalSearchParams<{ id: string }>();
  const config = useVenueConfig(business.id);
  if (config.isPending) return <Loading />;
  if (config.isError) return <ErrorState code={config.error.code} onRetry={() => void config.refetch()} />;
  const existing = id === 'new' ? null : config.data.addons.find((a) => a.id === id) ?? null;
  if (id !== 'new' && !existing) return <ErrorState code="not_found" />;
  return <AddonForm key={existing?.id ?? 'new'} existing={existing} />;
}

function AddonForm({ existing }: { existing: VenueAddon | null }) {
  const router = useRouter();
  const { colors } = useTheme();
  const lang = currentLang();
  const backend = useBackend();
  const { business } = useBiz();
  const [nameAr, setNameAr] = useState(existing?.nameAr ?? '');
  const [nameEn, setNameEn] = useState(existing?.nameEn ?? '');
  const [price, setPrice] = useState(existing ? localDigits(String(existing.price), lang) : '');
  const [perGuest, setPerGuest] = useState(existing?.perGuest ?? false);
  const [active, setActive] = useState(existing?.active ?? true);
  const { errors, setErrors, edit } = useFormErrors<'name' | 'price' | 'form'>();
  const back = () => (router.canGoBack() ? router.back() : router.replace('/biz/venue'));
  const save = useBizAction(business.id, (input: Parameters<typeof backend.biz.saveVenueAddon>[1]) => backend.biz.saveVenueAddon(business.id, input));

  // In the server's order: the name first, then the price.
  const submit = async () => {
    if (!nameAr.trim()) { setErrors({ name: t('errors.name_required') }); return; }
    const amount = parsePrice(price);
    if (amount === null || amount > VENUE_LIMITS.addonPriceMax) { setErrors({ price: t('bizVenue.badAddonPrice') }); return; }
    setErrors({});
    try {
      await save.mutateAsync({ id: existing?.id, nameAr, nameEn, price: amount, perGuest, active });
      back();
    } catch (e) {
      setErrors({ form: errorText(e) });
    }
  };

  return (
    <Screen scroll>
      <Button label={t('bizCal.back')} variant="secondary" onPress={back} />
      <Banner title={t(existing ? 'bizVenue.addonEdit' : 'bizVenue.addonNew')} />
      <Field label={t('bizVenue.nameAr')} value={nameAr} onChangeText={edit(setNameAr, 'name')} noAutocorrect maxLength={VENUE_LIMITS.addonNameMax} error={errors.name} />
      <Field label={t('bizVenue.nameEn')} value={nameEn} onChangeText={setNameEn} noAutocorrect maxLength={VENUE_LIMITS.addonNameMax} />
      <Field label={t('bizVenue.addonPrice')} value={price} onChangeText={edit(setPrice, 'price')} keyboardType="decimal-pad" error={errors.price} />
      <Toggle label={t('bizVenue.perGuest')} value={perGuest} onChange={setPerGuest} hint={t('bizVenue.perGuestHint')} />
      <Toggle label={t('bizVenue.active')} value={active} onChange={setActive} />
      {errors.form ? <Txt color={colors.danger}>{errors.form}</Txt> : null}
      <Button label={t('bizVenue.save')} loading={save.isPending} onPress={() => void submit()} />
    </Screen>
  );
}
