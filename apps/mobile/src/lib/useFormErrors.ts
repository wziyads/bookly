import { useCallback, useState } from 'react';

export type FormErrors<K extends string> = Partial<Record<K, string>>;

/**
 * A form's errors by field. Saving sets them all at once (`setErrors`); a field's error goes as soon as that field
 * changes (`clear`, or a setter wrapped with `edit`), so a corrected field stops showing what was wrong before.
 */
export function useFormErrors<K extends string>() {
  const [errors, setErrors] = useState<FormErrors<K>>({});
  const clear = useCallback((...keys: K[]) => {
    setErrors((e) => {
      if (!keys.some((k) => e[k] !== undefined)) return e;
      const next = { ...e };
      for (const k of keys) delete next[k];
      return next;
    });
  }, []);
  /** `set`, also clearing the errors of `keys`: `onChangeText={edit(setName, 'name')}`. */
  const edit = <V,>(set: (v: V) => void, ...keys: K[]) => (v: V) => { clear(...keys); set(v); };
  /** Some field (not the form as a whole) has an error: say so by the submit button (see CheckAbove). */
  const anyFieldError = Object.entries(errors).some(([k, v]) => k !== 'form' && !!v);
  return { errors, setErrors, clear, edit, anyFieldError };
}
