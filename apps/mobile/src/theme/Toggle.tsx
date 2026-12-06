import { Switch, View } from 'react-native';

import { minTouch, space, useTheme } from './tokens';
import { Txt } from './ui';

/** A labelled on/off switch with an optional hint under it; `a11yLabel` when the screen reader needs more than the label. */
export function Toggle({ label, value, onChange, disabled = false, hint, a11yLabel }: {
  label: string; value: boolean; onChange: (v: boolean) => void; disabled?: boolean; hint?: string; a11yLabel?: string;
}) {
  const { colors } = useTheme();
  return (
    <View style={{ gap: space.xs }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.md, minHeight: minTouch }}>
        <Txt style={{ flex: 1 }}>{label}</Txt>
        <Switch
          accessibilityLabel={a11yLabel ?? label}
          accessibilityRole="switch"
          accessibilityState={{ checked: value, disabled }}
          value={value}
          disabled={disabled}
          onValueChange={onChange}
          trackColor={{ true: colors.primary, false: colors.border }}
          // React Native sets flex-start on every switch, which beats the row's own centring.
          style={{ alignSelf: 'center' }}
        />
      </View>
      {hint ? <Txt variant="small" muted>{hint}</Txt> : null}
    </View>
  );
}
