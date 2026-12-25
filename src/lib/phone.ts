/** Digits with the country code; a local UAE number gets +971. Null when it cannot be a phone number. */
export function cleanPhone(value: string) {
  let digits = value.replace(/[^\d+]/g, "");
  if (digits.startsWith("00")) digits = `+${digits.slice(2)}`;
  if (/^0\d{8,9}$/.test(digits)) digits = `+971${digits.slice(1)}`;
  return /^\+\d{8,15}$/.test(digits) ? digits : null;
}
