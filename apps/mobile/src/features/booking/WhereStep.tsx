import * as Location from 'expo-location';
import { useState } from 'react';
import { Linking, View } from 'react-native';

import type { BusinessDetail } from '@/data/types';
import { currentLang, t } from '@/i18n';
import type { AppErrorCode } from '@/lib/errors';
import { formatSar } from '@/lib/money';
import type { Draft } from '@/state/draft';
import { Icon } from '@/theme/Icon';
import { space, useTheme } from '@/theme/tokens';
import { Button, Card, Field, Segmented, Txt } from '@/theme/ui';

import { Counter, Notice } from './parts';
import { ADDRESS_MAX, homeErrors } from './rules';

type Locating = 'idle' | 'busy' | 'denied' | 'failed';

/**
 * The "where" step, only when the business and the service offer home visits: at the business (the default) or at
 * home. At home the device location is asked for only when the customer taps for it, and an address line is needed.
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
  const [tried, setTried] = useState(false);
  const [locating, setLocating] = useState<Locating>('idle');
  const errors = where === 'home' ? homeErrors(home) : {};
  const located = home.lat !== null && home.lng !== null;

  const locate = async () => {
    setLocating('busy');
    try {
      const permission = await Location.requestForegroundPermissionsAsync();
      if (!permission.granted) {
        setLocating('denied');
        return;
      }
      const { coords } = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      onLocation(coords.latitude, coords.longitude);
      setLocating('idle');
    } catch {
      setLocating('failed');
    }
  };

  const next = () => {
    setTried(true);
    if (Object.keys(errors).length === 0) onContinue();
  };

  return (
    <View style={{ gap: space.lg }}>
      {notice ? <Notice text={t(`errors.${notice}`, { defaultValue: t('errors.unknown') })} /> : null}
      <Segmented<Draft['where']>
        label={t('booking.steps.where')}
        options={[{ value: 'shop', label: t('booking.whereShop') }, { value: 'home', label: t('booking.whereHome') }]}
        value={where}
        onChange={onWhere}
      />

      {where === 'shop' ? (
        business.address || business.district ? <Txt muted>{business.address || business.district}</Txt> : null
      ) : (
        <Card style={{ gap: space.md }}>
          <Txt muted>
            {business.homeFee > 0 ? t('booking.whereHomeFee', { fee: formatSar(business.homeFee, lang) }) : t('booking.whereHomeFree')}
          </Txt>
          <Button label={t('booking.useMyLocation')} variant="secondary" loading={locating === 'busy'} onPress={() => void locate()} />
          {located ? (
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
            <Notice text={t('booking.locationFailed')} />
          ) : null}
          {tried && errors.location ? <Txt variant="small" color={colors.danger}>{t('booking.locationNeeded')}</Txt> : null}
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
