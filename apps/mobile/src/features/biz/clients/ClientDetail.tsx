import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { Counter } from '@/features/booking/parts';
import { currentLang, t } from '@/i18n';
import { joinList } from '@/lib/separator';
import { countText } from '@/i18n/count';
import { errorText } from '@/i18n/errorText';
import { dualDate, formatTime, riyadhDay } from '@/lib/dates';
import { localName } from '@/lib/names';
import { joinParts, speciesText } from '@/features/pets/petText';
import { useOpenLink } from '@/lib/useOpenLink';
import { useAuth } from '@/state/AuthProvider';
import { useBackend } from '@/state/BackendProvider';
import { useBizAction, useBizClients, useClientHistory } from '@/state/bizQueries';
import { Banner } from '@/theme/Banner';
import { space, useTheme } from '@/theme/tokens';
import { Button, Card, ErrorState, Field, Loading, Screen, Txt } from '@/theme/ui';

import { PackagesSection } from '@/features/packages/PackagesSection';

import { useBiz } from '../BizGate';
import { Badge, BizStatusBadge } from '../calendar/BizStatusBadge';

const NOTE_MAX = 1000;

export function ClientDetail() {
  const { business, isOwner } = useBiz();
  const { phone = '' } = useLocalSearchParams<{ phone: string }>();
  // The list row carries the name, counts, note and whether they are a site visitor; the history call carries the bookings.
  const clients = useBizClients(business.id, phone.replace(/\D/g, '').slice(-9), isOwner);
  const history = useClientHistory(business.id, phone);
  if (!isOwner) return <Screen><ErrorState code="forbidden" /></Screen>;
  if (clients.isPending || history.isPending) return <Loading />;
  const failed = clients.error ?? history.error;
  if (failed) return <ErrorState code={failed.code} onRetry={() => { void clients.refetch(); void history.refetch(); }} />;
  const client = clients.data?.pages.flat().find((c) => c.phone === phone);
  if (!client) return <ErrorState code="not_found" />;
  return (
    <Detail key={phone} phone={phone} name={client.name} visits={client.visits} noShows={client.noShows} note={client.note} visitor={client.visitor}
      history={history.data!} />
  );
}

function Detail({ phone, name, visits, noShows, note: initialNote, visitor, history }: {
  phone: string; name: string; visits: number; noShows: number; note: string; visitor: boolean;
  history: NonNullable<ReturnType<typeof useClientHistory>['data']>;
}) {
  const router = useRouter();
  const { colors } = useTheme();
  const lang = currentLang();
  const hijriFirst = useAuth().profile?.hijriFirst ?? true;
  const backend = useBackend();
  const { business } = useBiz();
  const { open } = useOpenLink();
  const [note, setNote] = useState(initialNote);
  const [message, setMessage] = useState<{ text: string; ok: boolean } | null>(null);
  const save = useBizAction(business.id, (text: string) => backend.biz.setClientNote(business.id, phone, text));
  const back = () => (router.canGoBack() ? router.back() : router.replace('/clients'));
  // At a pet clinic the client is the owner: their pets, from their visits (each visit is named after its pet).
  const pets = [...new Map(history.filter((b) => b.petId).map((b) => [b.petId, b])).values()]
    .map((b) => (b.pet ? `${b.personName ?? b.personFirstName} (${speciesText(b.pet.species)})` : b.personName ?? b.personFirstName));

  const saveNote = async () => {
    setMessage(null);
    try {
      await save.mutateAsync(note.trim());
      setMessage({ text: t('bizClients.noteSaved'), ok: true });
    } catch (e) {
      setMessage({ text: errorText(e), ok: false });
    }
  };

  return (
    <Screen scroll>
      <Button label={t('bizCal.back')} variant="secondary" onPress={back} />
      <Banner title={name} />
      {visitor ? <Badge icon="pin" label={t('bizClients.visitor')} color={colors.primary} /> : null}
      <Txt muted style={{ writingDirection: 'ltr', alignSelf: 'flex-start' }}>{phone}</Txt>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.md }}>
        <Txt>{countText('bizClients.visitsN', visits)}</Txt>
        {noShows ? <Txt color={noShows >= 2 ? colors.danger : colors.muted}>{countText('bizClients.noShowsN', noShows)}</Txt> : null}
      </View>
      {pets.length > 0 ? (
        <View style={{ gap: space.xs }}>
          <Txt variant="small" muted>{t('bizClients.pets')}</Txt>
          <Txt>{pets.join('، ')}</Txt>
        </View>
      ) : null}
      <Button label={t('bizClients.call')} variant="secondary" onPress={() => open(`tel:${phone}`)} />
      <Field label={t('bizClients.note')} value={note} onChangeText={(v) => { setMessage(null); setNote(v); }} multiline maxLength={NOTE_MAX} />
      <Counter count={note.length} max={NOTE_MAX} />
      <Txt variant="small" muted>{t('bizClients.noteHint')}</Txt>
      {message ? <Txt color={message.ok ? colors.primary : colors.danger}>{message.text}</Txt> : null}
      <Button label={t('bizClients.saveNote')} loading={save.isPending} onPress={() => void saveNote()} />
      <PackagesSection phone={phone} name={name} />
      <Txt variant="heading">{t('bizClients.history')}</Txt>
      {history.map((b) => (
        <Card key={b.id}>
          <View testID={`history-${b.id}`} style={{ gap: space.xs }}>
            <Txt>{localName(b.serviceNameAr, b.serviceNameEn, lang)}</Txt>
            {b.petId ? <Txt variant="small">{joinParts([b.personName ?? b.personFirstName, b.pet ? speciesText(b.pet.species) : null])}</Txt> : null}
            <Txt variant="small" muted>{joinList([dualDate(riyadhDay(new Date(b.start)), lang, hijriFirst), formatTime(b.start, lang)], lang)}</Txt>
            <Txt variant="small" muted>{b.staffName}</Txt>
            <BizStatusBadge status={b.status} />
          </View>
        </Card>
      ))}
    </Screen>
  );
}
