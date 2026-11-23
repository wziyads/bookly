import { toLatinDigits } from './digits';

/** Saudi mobile number in any common typing style to "+9665XXXXXXXX", or null. */
export function normalizeSaPhone(input: string): string | null {
  let d = toLatinDigits(input).replace(/\D/g, '');
  if (d.startsWith('00966')) d = d.slice(5);
  else if (d.startsWith('966')) d = d.slice(3);
  // The national 0 is often kept after the country code too ("+966 05…").
  if (d.startsWith('0')) d = d.slice(1);
  return /^5\d{8}$/.test(d) ? `+966${d}` : null;
}
