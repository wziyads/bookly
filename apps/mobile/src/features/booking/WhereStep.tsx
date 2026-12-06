import * as Location from 'expo-location';
import { useRef, useState } from 'react';
import { Linking, View } from 'react-native';

import type { BusinessDetail } from '@/data/types';
import { currentLang, t } from '@/i18n';
import { localName } from '@/lib/names';
import type { AppErrorCode } from '@/lib/errors';
import { formatSar } from '@/lib/money';
import type { Draft } from '@/state/draft';
import { Icon } from '@/theme/Icon';
import { space, useTheme } from '@/theme/tokens';
import { Button, Card, ErrorText, Field, Segmented, Txt } from '@/theme/ui';

import { Counter, Notice } from './parts';
import { ADDRESS_MAX, homeErrors } from './rules';

type Locating = 'idle' | 'busy' | 'denied' | 'failed';

/** How long the device may take to find the location before the customer is told and offered a retry. */
const LOCATION_TIMEOUT_MS = 15_000;

/** The device's position, or a rejection once `ms` have passed without one. */
function positionWithin(ms: number): Promise<Location.LocationObject> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('location timeout')), ms); });
  return Promise.race([Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }), timeout])
    .finally(() => clearTimeout(timer));
}

/**
 * The "where" step, only when the business and the service offer home visits: at the business (the default) or at
 * home. At home the device location is asked for only when the customer taps for it (given up after 15 seconds), and
 * an address line is needed. A location outside the business's radius is said at once (the server checks it again).
 */
export function WhereStep({ business, where, home, notice, onWhere, onAddress, onLocation, onContinue }: {
  business: BusinessDetail;
  where: Draft['where'];
  home: Draft['home'];
  /** Why Confirm sent the customer back here (out of the area, for example). */
  notice: AppErrorCode | null;
  onWhere: (where: Draft['where']) => void;
  onAddress: (address: string) => void;
  onLocation: (lat: number, lng: number) => void;
  onContinue: () => void;
}) {
  const { colors } = useTheme();
  const lang = currentLang();
  const district = localName(business.district, business.districtEn, lang);
  const [tried, setTried] = useState(false);
  const [locating, setLocating] = useState<Locating>('idle');
  const attempt = useRef(0); // a late answer from an attempt given up (or replaced) is ignored
  const errors = where === 'home' ? homeErrors(home, business) : {};
  const located = home.lat !== null && home.lng !== null;
  // Said here when the location is known, so the server's same refusal is not shown twice.
  const shownNotice = notice === 'out_of_area' && errors.area ? null : notice;

  const locate = async () => {
    const mine = ++attempt.current;
    setLocating('busy');
    try {
      const permission = await Location.requestForegroundPermissionsAsync();
      if (mine !== attempt.current) return;
      if (!permission.granted) {
        setLocating('denied');
        return;
      }
      const { coords } = await positionWithin(LOCATION_TIMEOUT_MS);
      if (mine !== attempt.current) return;
      onLocation(coords.latitude, coords.longitude);
      setLocating('idle');
    } catch {
      if (mine === attempt.current) setLocating('failed');
    }
  };

  const next = () => {
    setTried(true);
    if (Object.keys(errors).length === 0) onContinue();
  };

  return (
    <View style={{ gap: space.lg }}>
      {shownNotice ? <Notice text={t(`errors.${shownNotice}`, { defaultValue: t('errors.unknown') })} /> : null}
      <Segmented<Draft['where']>
        label={t('booking.steps.where')}
        options={[{ value: 'shop', label: t('booking.whereShop') }, { value: 'home', label: t('booking.whereHome') }]}
        value={where}
        onChange={onWhere}
      />

      {where === 'shop' ? (
        business.address || district ? <Txt muted>{business.address || district}</Txt> : null
      ) : (
        <Card style={{ gap: space.md }}>
          <Txt muted>
            {business.homeFee > 0 ? t('booking.whereHomeFee', { fee: formatSar(business.homeFee, lang) }) : t('booking.whereHomeFree')}
          </Txt>
          <Button label={t('booking.useMyLocation')} variant="secondary" loading={locating === 'busy'} onPress={() => void locate()} />
          {errors.area ? (
            <Notice text={t(`errors.${errors.area}`)} />
          ) : located ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
              <Icon name="check-circle" color={colors.accent} />
              <Txt color={colors.accent}>{t('booking.locationSet')}</Txt>
            </View>
          ) : null}
          {locating === 'denied' ? (
            <Notice text={t('booking.locationDenied')}>
              <Button label={t('booking.openSettings')} variant="secondary" onPress={() => void Linking.openSettings().catch(() => {})} />
            </Notice>
          ) : locating === 'failed' ? (
            <Notice text={t('booking.locationFailed')}>
              <Button label={t('common.retry')} variant="secondary" onPress={() => void locate()} />
            </Notice>
          ) : null}
          {tried && errors.location ? <ErrorText text={t('booking.locationNeeded')} variant="small" /> : null}
          <Field
            label={t('booking.homeAddress')}
            value={home.address}
            onChangeText={onAddress}
            maxLength={ADDRESS_MAX}
            multiline
            autoComplete="street-address"
            style={{ minHeight: 88, textAlignVertical: 'top', paddingVertical: space.sm }}
            error={tried && errors.address ? t(`errors.${errors.address}`) : undefined}
          />
          <Txt variant="small" muted>{t('booking.homeAddressHint')}</Txt>
          <Counter count={home.address.length} max={ADDRESS_MAX} />
          <Txt variant="small" muted>{t('booking.homePrivacy')}</Txt>
        </Card>
      )}

      <Button label={t('booking.continue')} onPress={next} />
    </View>
  );
}
