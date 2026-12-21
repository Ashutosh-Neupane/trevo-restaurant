/** Nepali SIM numbers: 10 digits starting 96, 97 or 98 (+977 and spaces or dashes are allowed when typing). */
const NEPAL_MOBILE = /^9[678]\d{8}$/;

/** Only what a phone number may hold while typing; letters are dropped. */
export const typedPhone = (raw: string): string => raw.replace(/[^\d+\-\s()]/g, '').slice(0, 17);

/** The plain 10 digits, or '' when it is not a Nepali mobile number. */
export function nepalMobile(raw: string): string {
  let digits = raw.replace(/\D/g, '');
  if (digits.startsWith('977') && digits.length === 13) digits = digits.slice(3);
  return NEPAL_MOBILE.test(digits) ? digits : '';
}

export const PHONE_HINT = 'A Nepali mobile number: 10 digits starting with 96, 97 or 98, for example 9841234567.';
