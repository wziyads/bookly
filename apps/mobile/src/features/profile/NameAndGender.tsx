import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';

import type { Gender } from '@/data/types';
import { currentLang, t } from '@/i18n';
import { errorText } from '@/i18n/errorText';
import { genderChangeHave } from '@/lib/genderChange';
import { NAME_MAX } from '@/lib/names';
import { Counter } from '@/features/booking/parts';
import { useAuth } from '@/state/AuthProvider';
import { useBackend } from '@/state/BackendProvider';
import { useBrowse } from '@/state/browse';
import { useMyBookings } from '@/state/queries';
import { ConfirmDialog } from '@/theme/ConfirmDialog';
import { space, useTheme } from '@/theme/tokens';
import { Button, Field, Segmented, Txt } from '@/theme/ui';

/** The editable part of the profile. Same rules as onboarding: a name (at most 80 characters) and a gender. */
export function NameAndGender() {
  const { colors } = useTheme();
  const backend = useBackend();
  const { profile, refreshProfile } = useAuth();
  const { setGender: setBrowseGender } = useBrowse();
  // Only a loaded list can warn; loading or failed never blocks saving.
  const selfUpcoming = (useMyBookings(true).data ?? []).filter((b) => b.forSelf).length;
  const [confirming, setConfirming] = useState(false);
  const saving = useRef(false); // set at once, so two presses in one tick save once
  const [name, setName] = useState(profile?.fullName ?? '');
  const [gender, setGender] = useState<Gender | ''>(profile?.gender ?? '');
  // Signing out mid-save removes this form; nothing may be set after that.
  const mounted = useRef(true);
  useEffect(() => () => { mounted.current = false; }, []);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; ok: boolean } | null>(null);

  const edit = <T,>(set: (v: T) => void) => (v: T) => {
    setMessage(null);
    set(v);
  };

  const save = async () => {
    const fullName = name.trim();
    if (fullName === '') return setMessage({ text: t('errors.name_required'), ok: false });
    if (fullName.length > NAME_MAX) return setMessage({ text: t('profile.nameTooLong'), ok: false });
    if (gender === '') return setMessage({ text: t('errors.gender_required'), ok: false });
    if (gender !== profile?.gender && selfUpcoming > 0) {
      setConfirming(true);
      return;
    }
    await commit(fullName, gender);
  };

  const commit = async (fullName: string, newGender: Gender) => {
    if (saving.current) return;
    saving.current = true;
    setBusy(true);
    setMessage(null);
    try {
      await backend.updateProfile({ fullName, gender: newGender });
      await refreshProfile();
      if (!mounted.current) return;
      // Home follows the gender the customer says they are, once it has actually changed.
      if (newGender !== profile?.gender) setBrowseGender(newGender);
      setMessage({ text: t('profile.saved'), ok: true });
    } catch (e) {
      if (mounted.current) setMessage({ text: errorText(e), ok: false });
    } finally {
      saving.current = false;
      if (mounted.current) setBusy(false);
    }
  };

  return (
    <View style={{ gap: space.lg }}>
      <View style={{ gap: space.xs }}>
        <Field label={t('profile.name')} value={name} onChangeText={edit(setName)} noAutocorrect textContentType="name" autoComplete="name" />
        <Counter count={name.trim().length} max={NAME_MAX} />
      </View>
      <View style={{ gap: space.xs }}>
        <Txt variant="small" muted>{t('profile.gender')}</Txt>
        <Segmented<Gender | ''>
          label={t('profile.gender')}
          value={gender}
          onChange={edit(setGender)}
          options={[{ value: 'male', label: t('auth.male') }, { value: 'female', label: t('auth.female') }]}
        />
        <Txt variant="small" muted>{t('profile.genderNote')}</Txt>
      </View>
      {message ? (
        <View accessibilityRole="alert" accessibilityLiveRegion="polite">
          <Txt color={message.ok ? colors.primary : colors.danger}>{message.text}</Txt>
        </View>
      ) : null}
      <Button label={t('profile.save')} onPress={() => void save()} loading={busy} />
      <ConfirmDialog
        visible={confirming}
        title={t('profile.genderChangeTitle')}
        confirmLabel={t('profile.genderChangeConfirm')}
        cancelLabel={t('profile.genderChangeKeep')}
        onConfirm={() => {
          setConfirming(false);
          if (gender !== '') void commit(name.trim(), gender);
        }}
        loading={busy}
        onCancel={() => {
          setConfirming(false);
          setGender(profile?.gender ?? '');
        }}>
        <Txt>{genderChangeHave(selfUpcoming, currentLang())}</Txt>
        <Txt>{t('profile.genderChangeBody')}</Txt>
      </ConfirmDialog>
    </View>
  );
}
