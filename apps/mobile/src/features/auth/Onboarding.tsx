import { Link, useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Pressable, View } from 'react-native';

import type { Gender } from '@/data/types';
import { errorText } from '@/i18n/errorText';
import { currentLang, t } from '@/i18n';
import { useAuth } from '@/state/AuthProvider';
import { useBackend } from '@/state/BackendProvider';
import { Banner } from '@/theme/Banner';
import { safeReturnTo } from '@/state/useRequireAuth';
import { minTouch, radius, space, useTheme } from '@/theme/tokens';
import { Button, Field, Screen, Segmented, Txt } from '@/theme/ui';

const CHECK = '\u2713';

export function Onboarding() {
  const backend = useBackend();
  const router = useRouter();
  const { colors } = useTheme();
  const { profile, refreshProfile } = useAuth();
  const { returnTo } = useLocalSearchParams<{ returnTo?: string }>();
  const [fullName, setFullName] = useState('');
  const [gender, setGender] = useState<Gender | ''>('');
  const [consent, setConsent] = useState(false);
  const [error, setError] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);

  // Start from what is already saved (a half-finished profile), once, unless the customer has begun typing.
  const prefilled = useRef(false);
  useEffect(() => {
    if (!profile || prefilled.current) return;
    prefilled.current = true;
    setFullName((n) => n || profile.fullName);
    setGender((g) => g || profile.gender || '');
  }, [profile]);

  const canContinue = fullName.trim() !== '' && gender !== '' && consent;

  const save = async () => {
    if (gender === '' || !canContinue) return;
    setError(undefined);
    setBusy(true);
    try {
      await backend.updateProfile({
        fullName: fullName.trim(),
        gender,
        consentedAt: new Date().toISOString(),
        locale: currentLang(),
      });
      await refreshProfile();
      router.replace(safeReturnTo(returnTo));
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen scroll>
      <Banner title={t('auth.onboardingTitle')} />
      <Field label={t('auth.fullName')} value={fullName} onChangeText={setFullName} noAutocorrect textContentType="name" autoComplete="name" />
      <View style={{ gap: space.xs }}>
        <Txt variant="small" muted>{t('auth.gender')}</Txt>
        <Segmented<Gender | ''>
          value={gender}
          onChange={setGender}
          options={[
            { value: 'male', label: t('auth.male') },
            { value: 'female', label: t('auth.female') },
          ]}
        />
      </View>
      <Pressable
        accessibilityRole="checkbox"
        accessibilityLabel={t('auth.consent')}
        accessibilityState={{ checked: consent }}
        onPress={() => setConsent((c) => !c)}
        style={{ minHeight: minTouch, flexDirection: 'row', alignItems: 'center', gap: space.md }}>
        <View
          style={{
            width: 24,
            height: 24,
            borderRadius: radius.sm / 2,
            borderWidth: 2,
            borderColor: colors.primary,
            backgroundColor: consent ? colors.primary : 'transparent',
            alignItems: 'center',
            justifyContent: 'center',
          }}>
          {consent ? <Txt color={colors.onPrimary}>{CHECK}</Txt> : null}
        </View>
        <Txt style={{ flex: 1 }}>{t('auth.consent')}</Txt>
      </Pressable>
      <Link href="/(auth)/privacy" asChild>
        <Pressable accessibilityRole="link" style={{ minHeight: minTouch, justifyContent: 'center' }}>
          <Txt color={colors.primary}>{t('auth.privacyLink')}</Txt>
        </Pressable>
      </Link>
      {error ? <Txt color={colors.danger}>{error}</Txt> : null}
      <Button label={t('auth.continue')} onPress={() => void save()} disabled={!canContinue} loading={busy} />
    </Screen>
  );
}
