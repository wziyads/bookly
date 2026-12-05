import { useRouter } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { VENUE_LIMITS } from '@/data/venue';
import { Counter, Notice } from '@/features/booking/parts';
import { termsVersionText } from '@/features/venue/venueText';
import { currentLang, t } from '@/i18n';
import { errorText } from '@/i18n/errorText';
import { dualDate, riyadhDay } from '@/lib/dates';
import { useAuth } from '@/state/AuthProvider';
import { useBackend } from '@/state/BackendProvider';
import { useBizAction, useVenueConfig } from '@/state/bizQueries';
import { Banner } from '@/theme/Banner';
import { ConfirmDialog } from '@/theme/ConfirmDialog';
import { space } from '@/theme/tokens';
import { Button, Card, ErrorState, Field, Loading, Screen, Txt } from '@/theme/ui';

import { useBiz } from '../BizGate';

/** Route /biz/venue-terms (owner): the current terms in full, and a new version published after a confirmation. */
export function VenueTermsEditor() {
  const router = useRouter();
  const lang = currentLang();
  const hijriFirst = useAuth().profile?.hijriFirst ?? true;
  const backend = useBackend();
  const { business } = useBiz();
  const config = useVenueConfig(business.id);
  const [body, setBody] = useState<string | null>(null); // null: the current text, untouched
  const [confirm, setConfirm] = useState(false);
  const [notice, setNotice] = useState<{ text: string; ok: boolean } | null>(null);
  const publish = useBizAction(business.id, (text: string) => backend.biz.publishVenueTerms(business.id, text));
  const back = () => (router.canGoBack() ? router.back() : router.replace('/biz/venue'));

  if (config.isPending) return <Loading />;
  if (config.isLoadingError) return <ErrorState code={config.error.code} onRetry={() => void config.refetch()} />;
  const current = config.data.terms;
  const text = body ?? current?.body ?? '';

  const run = async () => {
    try {
      const id = await publish.mutateAsync(text);
      setConfirm(false);
      const fresh = await backend.biz.venueConfig(business.id);
      const version = termsVersionText(fresh.terms?.version ?? 1);
      setNotice({ text: id === current?.id ? t('bizVenue.unchanged', { version }) : t('bizVenue.published', { version }), ok: true });
      setBody(null);
    } catch (e) {
      setConfirm(false);
      setNotice({ text: errorText(e), ok: false });
    }
  };

  return (
    <Screen scroll>
      <Button label={t('bizCal.back')} variant="secondary" onPress={back} />
      <Banner title={t('bizVenue.termsTitle')} />
      {current ? (
        <Card style={{ gap: space.sm }}>
          <Txt variant="small" muted>
            {t('bizVenue.versionOf', { version: termsVersionText(current.version), date: dualDate(riyadhDay(new Date(current.createdAt)), lang, hijriFirst) })}
          </Txt>
          <Txt selectable>{current.body}</Txt>
        </Card>
      ) : <Txt muted>{t('bizVenue.termsNone')}</Txt>}
      <Txt variant="small" muted>{t('bizVenue.termsHint')}</Txt>
      <View style={{ gap: space.xs }}>
        <Field label={t('bizVenue.termsBody')} value={text} onChangeText={(v) => { setNotice(null); setBody(v); }} multiline maxLength={VENUE_LIMITS.termsMax}
          style={{ minHeight: 160, textAlignVertical: 'top', paddingVertical: space.sm }} />
        <Counter count={text.length} max={VENUE_LIMITS.termsMax} />
      </View>
      {notice ? <Notice tone={notice.ok ? 'info' : 'danger'} text={notice.text} /> : null}
      <Button label={t('bizVenue.publish')} loading={publish.isPending} onPress={() => { setNotice(null); setConfirm(true); }} />
      <ConfirmDialog visible={confirm} title={t('bizVenue.publishTitle')} confirmLabel={t('bizVenue.publishConfirm')} cancelLabel={t('bizVenue.keep')}
        loading={publish.isPending} onConfirm={() => void run()} onCancel={() => setConfirm(false)}>
        <Txt>{t('bizVenue.publishBody')}</Txt>
      </ConfirmDialog>
    </Screen>
  );
}
