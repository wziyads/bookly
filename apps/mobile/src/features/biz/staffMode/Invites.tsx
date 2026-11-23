import { useRouter } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import type { StaffInvite } from '@/data/bizTypes';
import { currentLang, t } from '@/i18n';
import { errorText } from '@/i18n/errorText';
import { localName } from '@/lib/names';
import { useBackend } from '@/state/BackendProvider';
import { useBizAction, useMyInvites } from '@/state/bizQueries';
import { useMode } from '@/state/mode';
import { space, useTheme } from '@/theme/tokens';
import { Button, Card, Txt } from '@/theme/ui';

/** Staff invitations for the signed-in user (a business added their verified phone); accept or decline each. */
export function Invites() {
  const router = useRouter();
  const { colors } = useTheme();
  const lang = currentLang();
  const backend = useBackend();
  const { enterBusiness } = useMode();
  const invites = useMyInvites();
  const [accepted, setAccepted] = useState<StaffInvite | null>(null);
  const [error, setError] = useState<string | null>(null);
  const answer = useBizAction(null, (v: { staffId: string; accept: boolean }) => backend.biz.answerInvite(v.staffId, v.accept));

  const respond = async (inv: StaffInvite, accept: boolean) => {
    setError(null);
    try {
      await answer.mutateAsync({ staffId: inv.staffId, accept });
      if (accept) setAccepted(inv);
    } catch (e) {
      setError(errorText(e));
    }
  };

  const open = async (businessId: string) => {
    await enterBusiness(businessId);
    router.replace('/calendar');
  };

  const list = invites.data ?? [];
  if (!list.length && !accepted) return null;
  return (
    <Card>
      <Txt variant="heading">{t('bizInvite.title')}</Txt>
      {list.map((inv) => (
        <View key={inv.staffId} style={{ gap: space.sm }}>
          <Txt>{t('bizInvite.body', { business: localName(inv.businessNameAr, inv.businessNameEn, lang), name: inv.staffName })}</Txt>
          <View style={{ flexDirection: 'row', gap: space.sm }}>
            <View style={{ flex: 1 }}><Button label={t('bizInvite.accept')} disabled={answer.isPending} onPress={() => void respond(inv, true)} /></View>
            <View style={{ flex: 1 }}><Button label={t('bizInvite.decline')} variant="secondary" disabled={answer.isPending} onPress={() => void respond(inv, false)} /></View>
          </View>
        </View>
      ))}
      {accepted ? (
        <View style={{ gap: space.sm }}>
          <Txt color={colors.primary}>{t('bizInvite.accepted')}</Txt>
          <Button label={t('bizInvite.openBusiness')} onPress={() => void open(accepted.businessId)} />
        </View>
      ) : null}
      {error ? <Txt color={colors.danger}>{error}</Txt> : null}
    </Card>
  );
}
