import { useState } from 'react';
import { View } from 'react-native';

import { currentLang, setLanguage, t, type Lang } from '@/i18n';
import { errorText } from '@/i18n/errorText';
import { SignInPrompt } from '@/features/bookings/SignInPrompt';
import { AdminEntry } from '@/features/admin/AdminEntry';
import { BusinessEntry } from '@/features/biz/BusinessEntry';
import { Invites } from '@/features/biz/staffMode/Invites';
import { useAuth } from '@/state/AuthProvider';
import { useBackend } from '@/state/BackendProvider';
import { Banner } from '@/theme/Banner';
import { ConfirmDialog } from '@/theme/ConfirmDialog';
import { space, useTheme } from '@/theme/tokens';
import { Button, ErrorText, Loading, Screen, Segmented, Txt } from '@/theme/ui';

import { MyPackages } from '@/features/packages/MyPackages';
import { MyPets } from '@/features/pets/MyPets';

import { ContactUs } from './ContactUs';
import { DeleteAccount } from './DeleteAccount';
import { NameAndGender } from './NameAndGender';
import { NotificationsCard } from './NotificationsCard';
import { PrivacyLink } from './PrivacyLink';

const LANGS: { value: Lang; label: string }[] = [
  { value: 'ar', label: 'profile.arabic' },
  { value: 'en', label: 'profile.english' },
];

export function Profile() {
  const { colors } = useTheme();
  const backend = useBackend();
  const { status, profile, refreshProfile, signOut } = useAuth();
  const [lang, setLang] = useState<Lang>(currentLang());
  const [error, setError] = useState<string | null>(null);
  const [confirmOut, setConfirmOut] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  if (status === 'loading') return <Loading />;
  const ready = status === 'ready' && profile !== null;

  const changeLanguage = async (next: Lang) => {
    setError(null);
    // The device's choice never waits on the network; a save that fails is healed by useSyncLocale.
    setLang(next);
    if (ready) {
      backend.updateProfile({ locale: next }).then(() => refreshProfile()).catch(() => {});
    }
    await setLanguage(next);
  };

  const changeDateOrder = async (hijriFirst: boolean) => {
    setError(null);
    try {
      await backend.updateProfile({ hijriFirst });
      await refreshProfile();
    } catch (e) {
      setError(errorText(e));
    }
  };

  const doSignOut = async () => {
    setSigningOut(true);
    try {
      await signOut();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setSigningOut(false);
      setConfirmOut(false);
    }
  };

  const languagePicker = (
    <View style={{ gap: space.xs }}>
      <Txt variant="small" muted>{t('profile.language')}</Txt>
      <Segmented<Lang>
        label={t('profile.language')}
        options={LANGS.map((l) => ({ value: l.value, label: t(l.label) }))}
        value={lang}
        onChange={(v) => void changeLanguage(v)}
      />
    </View>
  );

  if (!ready) {
    return (
      <SignInPrompt returnTo="/profile" title={t('profile.title')} prompt={t('profile.signInPrompt')} extra={<>{languagePicker}<ContactUs /><PrivacyLink /></>} />
    );
  }

  return (
    <Screen scroll>
      <Banner title={t('profile.title')} />
      {backend.mode === 'demo' ? <Txt variant="small" color={colors.accent}>{t('profile.demoMode')}</Txt> : null}
      <Invites />
      <NameAndGender />
      <View style={{ gap: space.xs }}>
        <Txt variant="small" muted>{t('profile.phone')}</Txt>
        <Txt style={{ writingDirection: 'ltr' }}>{profile.phone ?? ''}</Txt>
      </View>
      {languagePicker}
      <View style={{ gap: space.xs }}>
        <Txt variant="small" muted>{t('profile.dateOrder')}</Txt>
        <Segmented<'hijri' | 'gregorian'>
          label={t('profile.dateOrder')}
          options={[{ value: 'hijri', label: t('profile.hijriFirst') }, { value: 'gregorian', label: t('profile.gregorianFirst') }]}
          value={profile.hijriFirst ? 'hijri' : 'gregorian'}
          onChange={(v) => void changeDateOrder(v === 'hijri')}
        />
      </View>
      <MyPets />
      <MyPackages />
      <NotificationsCard />
      <AdminEntry />
      <BusinessEntry />
      <ContactUs />
      <PrivacyLink />
      {error ? <ErrorText text={error} /> : null}
      <Button label={t('profile.signOut')} variant="secondary" onPress={() => setConfirmOut(true)} />
      <DeleteAccount />
      <ConfirmDialog
        visible={confirmOut}
        title={t('profile.signOutTitle')}
        confirmLabel={t('profile.signOutConfirm')}
        cancelLabel={t('profile.signOutKeep')}
        loading={signingOut}
        onConfirm={() => void doSignOut()}
        onCancel={() => setConfirmOut(false)}>
        <Txt>{t('profile.signOutBody')}</Txt>
      </ConfirmDialog>
    </Screen>
  );
}
