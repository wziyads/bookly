import { useState } from 'react';
import { Pressable, View } from 'react-native';

import type { BusinessDetail, Gender } from '@/data/types';
import { currentLang, t } from '@/i18n';
import { localDigits } from '@/lib/digits';
import type { AppErrorCode } from '@/lib/errors';
import { localName, NAME_MAX } from '@/lib/names';
import { useAuth } from '@/state/AuthProvider';
import { newGroupPerson, type GroupDraft, type GroupDraftPerson } from '@/state/draft';
import { Icon } from '@/theme/Icon';
import { minTouch, space, useTheme } from '@/theme/tokens';
import { Toggle } from '@/theme/Toggle';
import { Button, Card, Chip, Field, Segmented, Txt } from '@/theme/ui';

import { Counter, Notice } from '@/features/booking/parts';

import { groupErrorText, MAX_PEOPLE, MIN_PEOPLE, noErrors, personOf, servicesFor, type Me, type PersonErrors } from './rules';

const nameError = (code: AppErrorCode) => (code === 'duplicate' ? t('group.duplicateName') : t(`errors.${code}`));

function PersonCard({ n, person, errors, show, business, me, canRemove, onChange, onSelf, onRemove }: {
  n: number;
  person: GroupDraftPerson;
  errors: PersonErrors;
  show: boolean;
  business: BusinessDetail;
  me: Me | null;
  canRemove: boolean;
  onChange: (patch: Partial<GroupDraftPerson>) => void;
  onSelf: (on: boolean) => void;
  onRemove: () => void;
}) {
  const { colors } = useTheme();
  const lang = currentLang();
  const { status } = useAuth();
  const number = localDigits(String(n), lang);
  const { gender } = personOf(person, me);
  const services = servicesFor(business, gender, person.self);
  const setGender = (g: Gender) => {
    if (g === person.gender) return;
    // A service of the other section no longer fits.
    const keep = business.services.find((s) => s.id === person.serviceId)?.gender === g;
    onChange({ gender: g, ...(keep ? null : { serviceId: null }) });
  };

  return (
    <View testID={`person-${n}`}>
      <Card style={{ gap: space.md }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.md }}>
          <Txt variant="heading" heading>{t('group.person', { n: number })}</Txt>
          {canRemove ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('group.removeA11y', { n: number })}
              onPress={onRemove}
              hitSlop={space.sm}
              style={{ minHeight: minTouch, minWidth: minTouch, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.xs }}>
              <Icon name="close" size={18} color={colors.danger} />
              <Txt color={colors.danger}>{t('group.remove')}</Txt>
            </Pressable>
          ) : null}
        </View>

        <Toggle label={t('group.me')} a11yLabel={t('group.meA11y', { n: number })} value={person.self} onChange={onSelf} />
        {person.self ? (
          <>
            {me ? <Txt muted>{t('booking.meName', { name: me.name })}</Txt> : status === 'signedOut' ? <Txt muted>{t('booking.meSignedOut')}</Txt> : null}
            {show && errors.name ? <Txt variant="small" color={colors.danger}>{nameError(errors.name)}</Txt> : null}
          </>
        ) : (
          <>
            <Field
              label={t('group.name')}
              value={person.name}
              onChangeText={(name) => onChange({ name })}
              maxLength={NAME_MAX}
              autoComplete="name"
              noAutocorrect
              error={show && errors.name ? nameError(errors.name) : undefined}
            />
            <Counter count={person.name.length} max={NAME_MAX} />
            <Txt variant="small" muted>{t('booking.guestGender')}</Txt>
            <Segmented<Gender | ''>
              label={t('booking.guestGender')}
              options={[{ value: 'male', label: t('booking.male') }, { value: 'female', label: t('booking.female') }]}
              value={person.gender ?? ''}
              onChange={(g) => g !== '' && setGender(g)}
            />
            {show && errors.gender ? <Txt variant="small" color={colors.danger}>{t('booking.pickGender')}</Txt> : null}
          </>
        )}

        <Txt variant="small" muted>{t('group.service')}</Txt>
        {services.length > 0 ? (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
            {services.map((s) => (
              <Chip key={s.id} label={localName(s.nameAr, s.nameEn, lang)} selected={person.serviceId === s.id} onPress={() => onChange({ serviceId: s.id })} />
            ))}
          </View>
        ) : (
          <Txt muted>{gender === null ? t('group.pickGenderFirst') : t('group.noServices')}</Txt>
        )}
        {show && errors.service && services.length > 0 ? <Txt variant="small" color={colors.danger}>{t('group.pickService')}</Txt> : null}
        {show && errors.section ? <Txt variant="small" color={colors.danger}>{t(`errors.${errors.section}`)}</Txt> : null}
      </Card>
    </View>
  );
}

/** Step 1: 2–6 people, each with a name and gender (or "me", from the profile) and one service of the business. */
export function PeopleStep({ business, draft, update, me, errors, forced, notice, onContinue }: {
  business: BusinessDetail;
  draft: GroupDraft;
  /** Changes to the people; the flow drops the chosen time with them. */
  update: (patch: Partial<GroupDraft>) => void;
  me: Me | null;
  errors: PersonErrors[];
  /** Sent back here (a refusal, or the profile after sign-in): show what is wrong without a tap first. */
  forced: boolean;
  notice: AppErrorCode | null;
  onContinue: () => void;
}) {
  const [tried, setTried] = useState(false);
  const show = tried || forced;
  const people = draft.people;
  const setPerson = (i: number, patch: Partial<GroupDraftPerson>) =>
    update({ people: people.map((p, j) => (j === i ? { ...p, ...patch } : p)) });
  // At most one person is "me".
  const setSelf = (i: number, on: boolean) =>
    update({ people: people.map((p, j) => (j === i ? { ...p, self: on } : on ? { ...p, self: false } : p)) });
  const add = () => {
    if (people.length >= MAX_PEOPLE) return;
    update({ people: [...people, newGroupPerson(draft.seq + 1)], seq: draft.seq + 1 });
  };
  const remove = (i: number) => {
    if (people.length > MIN_PEOPLE) update({ people: people.filter((_, j) => j !== i) });
  };
  const next = () => {
    setTried(true);
    if (noErrors(errors)) onContinue();
  };

  return (
    <View style={{ gap: space.lg }}>
      <Txt muted>{t('group.peopleHint')}</Txt>
      {notice ? <Notice text={groupErrorText(notice)} /> : null}
      {people.map((p, i) => (
        <PersonCard
          key={p.key}
          n={i + 1}
          person={p}
          errors={errors[i] ?? {}}
          show={show}
          business={business}
          me={me}
          canRemove={people.length > MIN_PEOPLE}
          onChange={(patch) => setPerson(i, patch)}
          onSelf={(on) => setSelf(i, on)}
          onRemove={() => remove(i)}
        />
      ))}
      <Button label={t('group.add')} variant="secondary" onPress={add} disabled={people.length >= MAX_PEOPLE} />
      {people.length >= MAX_PEOPLE ? <Txt variant="small" muted>{t('group.max')}</Txt> : null}
      <Button label={t('booking.continue')} onPress={next} />
    </View>
  );
}
