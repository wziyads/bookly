import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';

import { errorText } from '@/i18n/errorText';
import { t } from '@/i18n';
import { toLatinDigits } from '@/lib/digits';
import { useAuth } from '@/state/AuthProvider';
import { useBackend } from '@/state/BackendProvider';
import { safeReturnTo } from '@/state/useRequireAuth';
import { Button, Field, Screen, Txt } from '@/theme/ui';

const RESEND_AFTER = 30;

export function Verify() {
  const backend = useBackend();
  const router = useRouter();
  const { refreshProfile } = useAuth();
  const { phone = '', returnTo } = useLocalSearchParams<{ phone?: string; returnTo?: string }>();
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  const [resendAt, setResendAt] = useState(() => Date.now() + RESEND_AFTER * 1000);
  const [now, setNow] = useState(() => Date.now());
  const wait = Math.max(0, Math.ceil((resendAt - now) / 1000));

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  const confirm = async () => {
    setError(undefined);
    setBusy(true);
    try {
      await backend.verifyCode(phone, toLatinDigits(code));
      const profile = await backend.getProfile();
      await refreshProfile();
      const complete = profile.fullName.trim() !== '' && profile.gender !== null && profile.consentedAt !== null;
      if (complete) router.replace(safeReturnTo(returnTo));
      else router.replace({ pathname: '/(auth)/onboarding', params: returnTo ? { returnTo } : {} });
    } catch (e) {
      setError(errorText(e));
      setCode('');
    } finally {
      setBusy(false);
    }
  };

  const resend = async () => {
    setError(undefined);
    try {
      await backend.requestCode(phone);
      setResendAt(Date.now() + RESEND_AFTER * 1000);
      setNow(Date.now());
    } catch (e) {
      setError(errorText(e));
    }
  };

  return (
    <Screen scroll>
      <Txt variant="title">{t('auth.verifyTitle')}</Txt>
      <Txt muted>{t('auth.verifySubtitle', { phone })}</Txt>
      <Field
        label={t('auth.code')}
        value={code}
        onChangeText={(v) => setCode(toLatinDigits(v))}
        error={error}
        keyboardType="number-pad"
        textContentType="oneTimeCode"
        autoComplete="sms-otp"
        maxLength={6}
        style={{ writingDirection: 'ltr' }}
      />
      <Button label={t('auth.confirm')} onPress={() => void confirm()} loading={busy} />
      <Button label={t('auth.resend')} onPress={() => void resend()} disabled={wait > 0} variant="secondary" />
      {wait > 0 ? <Txt muted>{t('auth.resendIn', { seconds: wait })}</Txt> : null}
    </Screen>
  );
}
