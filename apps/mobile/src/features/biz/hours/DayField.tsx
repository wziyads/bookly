import { ScrollView, View } from 'react-native';

import { addDays } from '@/lib/dates';
import { useClock } from '@/state/clock';
import { space } from '@/theme/tokens';
import { Chip, Txt } from '@/theme/ui';

import { dayChipLabel } from '../calendar/dayLabel';

/** A day picker: chips for `days` days from `fromDay`. */
export function DayField({ label, value, onChange, fromDay, days }: { label: string; value: string; onChange: (d: string) => void; fromDay: string; days: number }) {
  const now = useClock()();
  const list = Array.from({ length: days }, (_, i) => addDays(fromDay, i));
  return (
    <View style={{ gap: space.xs }} accessibilityLabel={label}>
      <Txt variant="small" muted>{label}</Txt>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.sm }}>
        {list.map((d) => <Chip key={d} label={dayChipLabel(d, now)} selected={d === value} onPress={() => onChange(d)} />)}
      </ScrollView>
    </View>
  );
}
