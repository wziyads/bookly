import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';

import { errorText } from '@/i18n/errorText';
import { currentLang, t } from '@/i18n';
import { localDigits, ltrIsolate, toLatinDigits } from '@/lib/digits';
import { profileComplete } from '@/lib/profile';
import { useBackend } from '@/state/BackendProvider';
import { Banner } from '@/theme/Banner';
import { safeReturnTo } from '@/state/useRequireAuth';
import { Button, Field, Screen, Txt } from '@/theme/ui';

const RESEND_AFTER = 30;

export function Verify() {
  const backend = useBackend();
  const router = useRouter();
  const { phone = '', returnTo } = useLocalSearchParams<{ phone?: string; returnTo?: string }>();
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  const [resending, setResending] = useState(false);
  const [resendAt, setResendAt] = useState(() => Date.now() + RESEND_AFTER * 1000);
  const [now, setNow] = useState(() => Date.now());
  const wait = Math.max(0, Math.ceil((resendAt - now) / 1000));

  const waiting = wait > 0;
  useEffect(() => {
    if (!waiting) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [waiting, resendAt]);

  const confirm = async () => {
    setError(undefined);
    setBusy(true);
    try {
      await backend.verifyCode(phone, toLatinDigits(code));
    } catch (e) {
      setError(errorText(e));
      setCode('');
      setBusy(false);
      return;
    }
    // Signed in. A profile that fails to load is the auth provider's state to report, not an error here.
    try {
      const profile = await backend.getProfile();
      if (!profileComplete(profile)) {
        router.replace({ pathname: '/(auth)/onboarding', params: returnTo ? { returnTo } : {} });
        return;
      }
    } catch {
      // fall through to where the customer was going
    } finally {
      setBusy(false);
    }
    router.replace(safeReturnTo(returnTo));
  };

  const resend = async () => {
    setError(undefined);
    setResending(true);
    try {
      await backend.requestCode(phone);
      setResendAt(Date.now() + RESEND_AFTER * 1000);
      setNow(Date.now());
    } catch (e) {
      setError(errorText(e));
    } finally {
      setResending(false);
    }
  };

  // The number screen behind still holds what was typed, so only the wrong digit needs fixing.
  const changePhone = () => {
    if (router.canGoBack()) router.back();
    else router.replace({ pathname: '/(auth)/sign-in', params: returnTo ? { returnTo } : {} });
  };

  return (
    <Screen scroll>
      <Banner title={t('auth.verifyTitle')} />
      <Txt muted>{t('auth.verifySubtitle', { phone: ltrIsolate(phone) })}</Txt>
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
      <Button label={t('auth.resend')} onPress={() => void resend()} disabled={waiting || resending} variant="secondary" />
      {wait > 0 ? <Txt muted>{t('auth.resendIn', { seconds: localDigits(String(wait), currentLang()) })}</Txt> : null}
      <Button label={t('auth.changePhone')} onPress={changePhone} disabled={busy} variant="secondary" />
    </Screen>
  );
}
