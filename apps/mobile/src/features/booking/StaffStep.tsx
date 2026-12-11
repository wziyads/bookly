import type { ReactNode } from 'react';
import { Pressable, View } from 'react-native';

import { isPetClinic, type BusinessDetail, type Gender, type Service } from '@/data/types';
import { currentLang, t } from '@/i18n';
import { localName } from '@/lib/names';
import { Icon } from '@/theme/Icon';
import { minTouch, radius, space, useTheme } from '@/theme/tokens';
import { Button, Txt } from '@/theme/ui';

/** One choice of a list (a team member, a pet): title, hint and a check when chosen; `lead` goes before the title. */
export function Option({ title, hint, selected, onPress, lead }: { title: string; hint: string; selected: boolean; onPress: () => void; lead?: ReactNode }) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ selected }}
      onPress={onPress}
      style={{
        minHeight: minTouch,
        flexDirection: 'row',
        alignItems: 'center',
        gap: space.md,
        padding: space.lg,
        borderRadius: radius.md,
        borderWidth: selected ? 2 : 1,
        borderColor: selected ? colors.primary : colors.border,
        backgroundColor: colors.surface,
      }}>
      {lead}
      <View style={{ flex: 1, gap: space.xs }}>
        <Txt variant="heading">{title}</Txt>
        {hint ? <Txt variant="small" muted>{hint}</Txt> : null}
      </View>
      {selected ? <Icon name="check" color={colors.primary} /> : null}
    </Pressable>
  );
}

/** Step 2: any available team member (the default) or one who does this service. */
export function StaffStep({ business, service, personGender, staffId, onChange, onContinue }: {
  business: BusinessDetail;
  service: Service;
  /** The gender of the person served, when known. */
  personGender?: Gender | null;
  staffId: string | 'any';
  onChange: (staffId: string | 'any') => void;
  onContinue: () => void;
}) {
  const staff = business.staff.filter((p) => p.serviceIds.includes(service.id)
    && (!service.sameGenderStaff || !personGender || p.gender === personGender));
  const clinic = isPetClinic(business);
  return (
    <View style={{ gap: space.lg }}>
      <View style={{ gap: space.md }} accessibilityRole="radiogroup" accessibilityLabel={t(clinic ? 'booking.steps.staffClinic' : 'booking.steps.staff')}>
        <Option title={t(clinic ? 'booking.anyStaffClinic' : 'booking.anyStaff')} hint={t(clinic ? 'booking.anyStaffClinicHint' : 'booking.anyStaffHint')} selected={staffId === 'any'} onPress={() => onChange('any')} />
        {staff.map((p) => (
          <Option key={p.id} title={p.name} hint={localName(p.title, p.titleEn, currentLang())} selected={staffId === p.id} onPress={() => onChange(p.id)} />
        ))}
      </View>
      <Button label={t('booking.continue')} onPress={onContinue} />
    </View>
  );
}
