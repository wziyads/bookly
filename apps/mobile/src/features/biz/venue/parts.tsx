import type { ReactNode } from 'react';
import { Pressable, View } from 'react-native';

import { t } from '@/i18n';
import { listText } from '@/i18n/listText';
import { Icon } from '@/theme/Icon';
import { minTouch, radius, raised, space, useTheme } from '@/theme/tokens';
import { DISABLED_OPACITY, Txt } from '@/theme/ui';

import { Badge } from '../calendar/BizStatusBadge';

/** One choice among a few, listed down (session names can be long): each a radio with a 44 pt target. `disabled`: the choices show dimmed, not changeable. */
export function RadioList<T extends string>({ label, options, value, onChange, disabled = false }: {
  label: string; options: { value: T; label: string }[]; value: T; onChange: (v: T) => void; disabled?: boolean;
}) {
  const { colors } = useTheme();
  return (
    <View style={{ gap: space.xs }}>
      <Txt variant="small" muted>{label}</Txt>
      <View accessibilityRole="radiogroup" accessibilityLabel={label} style={{ gap: space.xs, opacity: disabled ? DISABLED_OPACITY : 1 }}>
        {options.map((o) => {
          const selected = o.value === value;
          return (
            <Pressable key={o.value} accessibilityRole="radio" accessibilityLabel={o.label} accessibilityState={{ selected, disabled }} disabled={disabled}
              onPress={() => onChange(o.value)}
              style={{ minHeight: minTouch, flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingVertical: space.xs, paddingHorizontal: space.md, borderRadius: radius.md,
                borderWidth: selected ? 2 : 1, borderColor: selected ? colors.primary : colors.border, backgroundColor: colors.surface }}>
              <Icon name={selected ? 'check-circle' : 'time'} size={18} color={selected ? colors.primary : colors.border} />
              <Txt style={{ flex: 1 }}>{o.label}</Txt>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

/** A tappable row of a list on the settings screen: a title, details under it, and an "off" badge. */
export function SettingsRow({ title, details = [], inactive = false, onPress, a11y }: {
  title: string; details?: (string | null)[]; inactive?: boolean; onPress: () => void; a11y?: string;
}) {
  const { colors } = useTheme();
  const lines = details.filter((d): d is string => Boolean(d));
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={a11y ?? listText([title, ...lines])} onPress={onPress}
      style={({ pressed }) => ({ minHeight: minTouch, padding: space.md, gap: space.xs, borderRadius: radius.lg, backgroundColor: colors.surface,
        opacity: pressed ? 0.85 : 1, ...raised(colors) })}>
      <Txt>{title}</Txt>
      {lines.map((l, i) => <Txt key={i} variant="small" muted>{l}</Txt>)}
      {inactive ? <Badge icon="eye-off" label={t('bizEd.inactive')} color={colors.muted} /> : null}
    </Pressable>
  );
}

/** A titled block with an optional add button on the side. */
export function Block({ title, hint, action, children }: { title: string; hint?: string; action?: ReactNode; children: ReactNode }) {
  return (
    <View style={{ gap: space.sm }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: space.md }}>
        <Txt variant="heading" heading style={{ flex: 1, minWidth: '45%' }}>{title}</Txt>
        {action}
      </View>
      {hint ? <Txt variant="small" muted>{hint}</Txt> : null}
      {children}
    </View>
  );
}

/** An on/off choice shown as a chip (an amenity): a checkbox to screen readers. */
export function CheckChip({ label, checked, onPress }: { label: string; checked: boolean; onPress: () => void }) {
  const { colors } = useTheme();
  return (
    <Pressable accessibilityRole="checkbox" accessibilityState={{ checked }} accessibilityLabel={label} onPress={onPress}
      style={{ minHeight: minTouch, paddingVertical: space.xs, paddingHorizontal: space.lg, borderRadius: radius.lg, borderWidth: 1, alignItems: 'center', justifyContent: 'center',
        borderColor: checked ? colors.primary : colors.border, backgroundColor: checked ? colors.primary : colors.surface }}>
      <Txt color={checked ? colors.onPrimary : colors.text}>{label}</Txt>
    </Pressable>
  );
}
