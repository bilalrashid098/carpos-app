const LOCAL_MOBILE = /^03\d{9}$/;
const CANONICAL_MOBILE = /^923\d{9}$/;
const DIGITS_AND_SEPARATORS = /^[\d\s-]+$/;

export class InvalidPhoneError extends Error {
  readonly code = 'PHONE_INVALID' as const;

  constructor() {
    super('Invalid phone');
    this.name = 'InvalidPhoneError';
  }
}

function digitsOnly(input: string): string {
  if (!DIGITS_AND_SEPARATORS.test(input)) {
    throw new InvalidPhoneError();
  }

  return input.replace(/[\s-]/g, '');
}

export function phoneCanonical(input: string): string {
  const digits = digitsOnly(input);

  if (LOCAL_MOBILE.test(digits)) {
    return `92${digits.slice(1)}`;
  }

  if (CANONICAL_MOBILE.test(digits)) {
    return digits;
  }

  throw new InvalidPhoneError();
}

export function formatPhone(canonical: string): string {
  if (!CANONICAL_MOBILE.test(canonical)) {
    throw new InvalidPhoneError();
  }

  const local = `0${canonical.slice(2)}`;
  return `${local.slice(0, 4)} ${local.slice(4)}`;
}
