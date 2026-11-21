import { useState } from 'react';
import { View } from 'react-native';

import type { Gender, Service } from '@/data/types';
import { currentLang, t } from '@/i18n';
import { localDigits } from '@/lib/digits';
import { useAuth } from '@/state/AuthProvider';
import type { Draft } from '@/state/draft';
import { space, useTheme } from '@/theme/tokens';
import { Button, Card, Field, Segmented, Txt } from '@/theme/ui';

import { guestErrors, NAME_MAX, sectionProblem } from './rules';

/** Step 1: who the booking is for. A guest needs a name and a gender; the phone is optional. */
export function PersonStep({ draft, update, service, personGender, onContinue }: {
  draft: Draft;
  update: (patch: Partial<Draft>) => void;
  service: Service;
  personGender: Gender | null;
  onContinue: () => void;
}) {
  const { colors } = useTheme();
  const lang = currentLang();
  const { status, profile } = useAuth();
  const [tried, setTried] = useState(false);
  const [phoneTouched, setPhoneTouched] = useState(false);
  const errors = draft.who === 'guest' ? guestErrors(draft.guest) : {};
  const blocked = sectionProblem(personGender, service);
  const setGuest = (patch: Partial<Draft['guest']>) => update({ guest: { ...draft.guest, ...patch } });

  const next = () => {
    setTried(true);
    if (!blocked && Object.keys(errors).length === 0) onContinue();
  };

  return (
    <View style={{ gap: space.lg }}>
      <Segmented<Draft['who']>
        label={t('booking.forWhom')}
        options={[{ value: 'me', label: t('booking.me') }, { value: 'guest', label: t('booking.guest') }]}
        value={draft.who}
        onChange={(who) => who !== draft.who && update({ who, slot: null })}
      />

      {draft.who === 'me' ? (
        status === 'ready' && profile ? (
          <Txt muted>{t('booking.meName', { name: profile.fullName })}</Txt>
        ) : status === 'signedOut' ? (
          <Txt muted>{t('booking.meSignedOut')}</Txt>
        ) : null
      ) : (
        <Card>
          <Field
            label={t('booking.guestName')}
            value={draft.guest.name}
            onChangeText={(name) => setGuest({ name })}
            maxLength={NAME_MAX}
            autoComplete="name"
            error={tried && errors.name ? t(`errors.${errors.name}`) : undefined}
          />
          <Txt variant="small" muted>
            {t('booking.counter', { count: localDigits(String(draft.guest.name.length), lang), max: localDigits(String(NAME_MAX), lang) })}
          </Txt>
          <Txt variant="small" muted>{t('booking.guestGender')}</Txt>
          <Segmented<Gender | ''>
            label={t('booking.guestGender')}
            options={[{ value: 'male', label: t('booking.male') }, { value: 'female', label: t('booking.female') }]}
            value={draft.guest.gender ?? ''}
            onChange={(g) => g !== '' && g !== draft.guest.gender && update({ guest: { ...draft.guest, gender: g }, slot: null })}
          />
          {tried && errors.gender ? <Txt variant="small" color={colors.danger}>{t('booking.pickGender')}</Txt> : null}
          <Field
            label={t('booking.guestPhone')}
            value={draft.guest.phone}
            onChangeText={(phone) => setGuest({ phone })}
            onBlur={() => setPhoneTouched(true)}
            keyboardType="phone-pad"
            autoComplete="tel"
            maxLength={20}
            style={{ writingDirection: 'ltr' }}
            error={(tried || phoneTouched) && errors.phone ? t(`errors.${errors.phone}`) : undefined}
          />
        </Card>
      )}

      {blocked ? <Txt color={colors.danger}>{t(`errors.${blocked}`)}</Txt> : null}
      <Button label={t('booking.continue')} onPress={next} disabled={blocked !== null} />
    </View>
  );
}
