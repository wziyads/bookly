/**
 * A database function's argument sent as SQL null when there is no value (for example "any team member", or a new city
 * with no id yet). The generated types have no null for a function's arguments, even where the function takes one, so the
 * null is cast here, in one place; it is sent exactly as an untyped call sends it.
 */
export const orNull = <T,>(value: T | null | undefined): T => (value ?? null) as T;
