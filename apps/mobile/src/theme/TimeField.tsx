import { Field } from './ui';

/** A wall-time input (HH:MM, 24-hour); the caller validates with parseTime. Always left to right. `a11y`: what a screen reader says, when the label alone needs its surroundings. */
export function TimeField({ label, a11y, value, onChangeText, error }: { label: string; a11y?: string; value: string; onChangeText: (v: string) => void; error?: string }) {
  return (
    <Field label={label} accessibilityLabel={a11y ?? label} value={value} onChangeText={onChangeText} error={error} placeholder="09:30"
      keyboardType="numbers-and-punctuation" maxLength={5} style={{ writingDirection: 'ltr', minWidth: 90 }} />
  );
}
