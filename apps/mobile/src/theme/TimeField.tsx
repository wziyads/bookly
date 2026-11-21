import { Field } from './ui';

/** A wall-time input (HH:MM, 24-hour); the caller validates with parseTime. Always left to right. */
export function TimeField({ label, value, onChangeText, error }: { label: string; value: string; onChangeText: (v: string) => void; error?: string }) {
  return (
    <Field label={label} value={value} onChangeText={onChangeText} error={error} placeholder="09:30"
      keyboardType="numbers-and-punctuation" maxLength={5} style={{ writingDirection: 'ltr', minWidth: 90 }} />
  );
}
