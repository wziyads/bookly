import { View } from 'react-native';

import type { GroupArrangement } from '@/data/types';
import { t } from '@/i18n';
import { space } from '@/theme/tokens';
import { Button, Segmented, Txt } from '@/theme/ui';

/** Step 2: everyone at once (each with a different staff member), or one after another. */
export function ArrangementStep({ value, onChange, onContinue }: {
  value: GroupArrangement;
  onChange: (value: GroupArrangement) => void;
  onContinue: () => void;
}) {
  return (
    <View style={{ gap: space.lg }}>
      <Segmented<GroupArrangement>
        label={t('bookings.arrangement')}
        options={[{ value: 'together', label: t('group.together') }, { value: 'sequence', label: t('group.sequence') }]}
        value={value}
        onChange={onChange}
      />
      <Txt muted>{t(value === 'together' ? 'group.togetherHint' : 'group.sequenceHint')}</Txt>
      <Button label={t('booking.continue')} onPress={onContinue} />
    </View>
  );
}
