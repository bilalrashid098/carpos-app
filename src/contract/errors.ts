export const errorCodes = [
  'NOT_IN_SHOP',
  'STOCK_SHORT',
  'BELOW_COST',
  'PLATE_OPEN',
  'DAY_LOCKED',
  'CLOSE_LOCKED',
  'SPLIT_MISMATCH',
  'LOGIN_LIMIT',
  'NEW_BILLS_STOPPED',
  'SHOP_SUSPENDED',
  'IDEMPOTENT_REPLAY',
  'PHONE_INVALID',
  'MECHANIC_REQUIRED',
  'COUNT_ALREADY_IN',
  'MECHANICS_STILL_OPEN',
  'SIDE_REQUIRED',
  'SIDE_EXHAUSTED',
  'PIN_TAKEN',
  'ALREADY_VOID',
  'RETURN_EXCEEDS_QTY',
] as const;

export type ErrorCode = (typeof errorCodes)[number];

export type ApiErrorBody = {
  code: ErrorCode;
};

const errorCodeSet: ReadonlySet<string> = new Set(errorCodes);

export function isErrorCode(value: string): value is ErrorCode {
  return errorCodeSet.has(value);
}
