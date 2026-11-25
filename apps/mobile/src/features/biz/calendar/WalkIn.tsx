import AsyncStorage from '@react-native-async-storage/async-storage';
import { useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';

import { PET_SIZES, type PetSize } from '@/data/types';
import { currentLang, t } from '@/i18n';
import { errorText } from '@/i18n/errorText';
import { localDigits } from '@/lib/digits';
import { toAppError } from '@/lib/errors';
import { formatSar } from '@/lib/money';
import { localName, NAME_MAX } from '@/lib/names';
import { normalizeSaPhone } from '@/lib/phone';
import { useBackend } from '@/state/BackendProvider';
import { useBizAction, useBizServices, useBizStaff } from '@/state/bizQueries';
import { useClock } from '@/state/clock';
import { Banner } from '@/theme/Banner';
import { space, useTheme } from '@/theme/tokens';
import { Button, Chip, EmptyState, Field, Loading, Screen, Txt } from '@/theme/ui';

import { sizeText } from '@/features/pets/petText';
import { useBiz } from '../BizGate';

const OFFSETS = [0, 15, 30, 60];
const lastKey = (businessId: string) => `walkin-last:${businessId}`;

/** A walk-in in two taps: open, add. The last service and team member used are chosen again. */
export function WalkIn() {
  const router = useRouter();
  const { colors } = useTheme();
  const lang = currentLang();
  const backend = useBackend();
  const clock = useClock();
  const { business, isOwner } = useBiz();
  const services = useBizServices(business.id);
  const staff = useBizStaff(business.id);
  const [serviceId, setServiceId] = useState<string | null>(null);
  const [staffId, setStaffId] = useState<string | null>(null);
  const [size, setSize] = useState<PetSize | null>(null);
  const [offset, setOffset] = useState(0);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [last, setLast] = useState<{ serviceId?: string; staffId?: string } | null>(null);
  const saving = useRef(false); // set at once, so two taps in one tick add one walk-in
  const add = useBizAction(business.id, (input: Parameters<typeof backend.biz.addWalkIn>[0]) => backend.biz.addWalkIn(input));

  useEffect(() => {
    let live = true;
    AsyncStorage.getItem(lastKey(business.id))
      .then((raw) => { if (live) setLast(raw ? JSON.parse(raw) : {}); })
      .catch(() => { if (live) setLast({}); });
    return () => { live = false; };
  }, [business.id]);

  const activeStaff = (staff.data ?? []).filter((m) => m.active && (isOwner || m.id === business.staffId));
  const doable = (svcId: string | null) => activeStaff.filter((m) => svcId !== null && m.serviceIds.includes(svcId));
  const activeServices = (services.data ?? []).filter((s) => s.active && activeStaff.some((m) => m.serviceIds.includes(s.id)));

  // Defaults once everything is loaded: the last choice if still valid, else the first that works.
  const chosenService = serviceId ?? (last && activeServices.find((s) => s.id === last.serviceId)?.id) ?? activeServices[0]?.id ?? null;
  const sizePrices = activeServices.find((s) => s.id === chosenService)?.sizePrices ?? null; // a size-priced service is charged by size
  const people = doable(chosenService);
  const chosenStaff = (staffId && people.some((m) => m.id === staffId) ? staffId : null)
    ?? (last && people.find((m) => m.id === last.staffId)?.id) ?? people[0]?.id ?? null;

  if (services.isPending || staff.isPending || last === null) return <Loading />;
  const back = () => (router.canGoBack() ? router.back() : router.replace('/calendar'));

  const submit = async () => {
    if (saving.current || !chosenService || !chosenStaff || (sizePrices && !size)) return;
    // Written as the customer screens write it («+966 05…», «05…», Arabic digits all become +9665…); the phone is optional.
    const sent = phone.trim() ? normalizeSaPhone(phone) : '';
    if (sent === null) {
      setError(t('errors.invalid_phone'));
      return;
    }
    saving.current = true;
    setError(null);
    try {
      const start = new Date(clock().getTime() + offset * 60_000).toISOString();
      await add.mutateAsync({ serviceId: chosenService, staffId: chosenStaff, start, name: name.trim(), phone: sent, ...(sizePrices && size ? { size } : {}) });
      try { await AsyncStorage.setItem(lastKey(business.id), JSON.stringify({ serviceId: chosenService, staffId: chosenStaff })); } catch { /* only a convenience */ }
      back();
    } catch (e) {
      setError(toAppError(e).code === 'staff_busy' ? t('bizCal.walkInBusy') : errorText(e));
      saving.current = false;
    }
  };

  return (
    <Screen scroll>
      <Button label={t('bizCal.back')} variant="secondary" onPress={back} />
      <Banner title={t('bizCal.walkInTitle')} />
      {activeServices.length === 0 ? <EmptyState title={t('bizCal.noServices')} /> : (
        <>
          <Txt variant="small" muted>{t('bizCal.walkInService')}</Txt>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
            {activeServices.map((s) => (
              <Chip key={s.id} label={localName(s.nameAr, s.nameEn, lang)} selected={s.id === chosenService} onPress={() => { if (s.id !== chosenService) setSize(null); setServiceId(s.id); }} />
            ))}
          </View>
          {sizePrices ? (
            <>
              <Txt variant="small" muted>{t('bizCal.walkInSize')}</Txt>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
                {PET_SIZES.map((z) => (
                  <Chip key={z} label={`${sizeText(z)} · ${formatSar(sizePrices[z], lang)}`} selected={size === z} onPress={() => setSize(z)} />
                ))}
              </View>
            </>
          ) : null}
          {isOwner ? (
            <>
              <Txt variant="small" muted>{t('bizCal.walkInStaff')}</Txt>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
                {people.map((m) => <Chip key={m.id} label={m.name} selected={m.id === chosenStaff} onPress={() => setStaffId(m.id)} />)}
              </View>
            </>
          ) : null}
          <Txt variant="small" muted>{t('bizCal.walkInStart')}</Txt>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
            {OFFSETS.map((n) => (
              <Chip key={n} label={n === 0 ? t('bizCal.now') : t('bizCal.inMinutes', { n: localDigits(String(n), lang) })} selected={offset === n} onPress={() => setOffset(n)} />
            ))}
          </View>
          <Field label={t('bizCal.walkInName')} value={name} onChangeText={setName} noAutocorrect maxLength={NAME_MAX} />
          <Field label={t('bizCal.walkInPhone')} value={phone} onChangeText={setPhone} keyboardType="phone-pad" style={{ writingDirection: 'ltr' }} />
          {error ? <Txt color={colors.danger}>{error}</Txt> : null}
          <Button label={t('bizCal.addWalkIn')} loading={add.isPending} disabled={!chosenStaff || (sizePrices !== null && !size)} onPress={() => void submit()} />
        </>
      )}
    </Screen>
  );
}
