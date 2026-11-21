import { Image, View } from 'react-native';

import type { PublicStaff } from '@/data/types';
import { t } from '@/i18n';
import { Icon } from '@/theme/Icon';
import { space, useTheme } from '@/theme/tokens';
import { Txt } from '@/theme/ui';

const AVATAR = 48;

function initials(name: string): string {
  return name.trim().split(/\s+/).slice(0, 2).map((w) => Array.from(w)[0] ?? '').join('');
}

/** A face photo only when the data carries a photo path (staff_public already applies consent); otherwise initials. */
function Avatar({ person, url }: { person: PublicStaff; url?: string }) {
  const { colors } = useTheme();
  const box = { width: AVATAR, height: AVATAR, borderRadius: AVATAR / 2, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.border } as const;
  if (person.photoPath !== null) {
    return (
      <View testID="staff-photo" style={box}>
        {url ? <Image accessibilityIgnoresInvertColors source={{ uri: url }} style={{ width: AVATAR, height: AVATAR, borderRadius: AVATAR / 2 }} />
          : <Icon name="person" color={colors.muted} />}
      </View>
    );
  }
  return (
    <View style={box}>
      <Txt variant="heading" color={colors.muted}>{initials(person.name)}</Txt>
    </View>
  );
}

/** Public staff of the section in view. */
export function StaffList({ staff, photoUrls = {} }: { staff: PublicStaff[]; photoUrls?: Record<string, string> }) {
  if (staff.length === 0) return <Txt muted>{t('business.noStaff')}</Txt>;
  return (
    <View style={{ gap: space.md }}>
      {staff.map((p) => (
        <View key={p.id} style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
          <Avatar person={p} url={p.photoPath ? photoUrls[p.photoPath] : undefined} />
          <View style={{ flex: 1 }}>
            <Txt variant="heading">{p.name}</Txt>
            {p.title ? <Txt muted>{p.title}</Txt> : null}
          </View>
        </View>
      ))}
    </View>
  );
}
