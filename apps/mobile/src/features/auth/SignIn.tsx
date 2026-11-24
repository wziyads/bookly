import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { I18nManager, View } from 'react-native';

import { errorText } from '@/i18n/errorText';
import { currentLang, t } from '@/i18n';
import { AppError } from '@/lib/errors';
import { localDigits, toLatinDigits } from '@/lib/digits';
import { normalizeSaPhone } from '@/lib/phone';
import { useBackend } from '@/state/BackendProvider';
import { Banner } from '@/theme/Banner';
import { space } from '@/theme/tokens';
import { Button, Field, Screen, Txt } from '@/theme/ui';

const PREFIX = '+966';
const DEMO_CODE = '123456';

export function SignIn() {
  const backend = useBackend();
  const router = useRouter();
  const { returnTo } = useLocalSearchParams<{ returnTo?: string }>();
  const [phone, setPhone] = useState('');
  const [error, setError] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);

  const send = async () => {
    const normalized = normalizeSaPhone(phone);
    if (!normalized) {
      setError(errorText(new AppError('invalid_phone')));
      return;
    }
    setError(undefined);
    setBusy(true);
    try {
      await backend.requestCode(normalized);
      router.push({ pathname: '/(auth)/verify', params: { phone: normalized, ...(returnTo ? { returnTo } : {}) } });
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen scroll>
      <Button label={t('auth.back')} variant="secondary" onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} />
      <Banner title={t('auth.title')} />
      <Txt muted>{t('auth.subtitle')}</Txt>
      {/* The row runs left to right so +966 sits before the number; the field gets the app's direction back so its
          label and error line up with the rest of the screen. */}
      <View style={{ direction: 'ltr', flexDirection: 'row', alignItems: 'flex-end', gap: space.sm }}>
        <Txt variant="heading" style={{ paddingBottom: space.md }}>{PREFIX}</Txt>
        <View style={{ flex: 1, direction: I18nManager.isRTL ? 'rtl' : 'ltr' }}>
          <Field
            label={t('auth.phone')}
            value={phone}
            onChangeText={(v) => setPhone(toLatinDigits(v))}
            error={error}
            keyboardType="number-pad"
            textContentType="telephoneNumber"
            autoComplete="tel"
            style={{ writingDirection: 'ltr', textAlign: 'left' }}
          />
        </View>
      </View>
      {backend.mode === 'demo' ? <Txt muted>{t('auth.demoMode', { code: localDigits(DEMO_CODE, currentLang()) })}</Txt> : null}
      <Button label={t('auth.sendCode')} onPress={() => void send()} loading={busy} />
    </Screen>
  );
}
