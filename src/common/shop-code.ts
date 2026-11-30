import { AppError } from './app-error';

const SHOP_CODE = /^[A-Z0-9]{4,8}$/;

export function normalizeShopCode(input: string): string {
  const code = input.trim().toUpperCase();
  if (!SHOP_CODE.test(code)) {
    throw new AppError(400, null, 'Shop code must be 4 to 8 letters or digits');
  }
  return code;
}

/** Login must not say whether the code format was the problem. */
export function shopCodeOrNull(input: string): string | null {
  const code = input.trim().toUpperCase();
  return SHOP_CODE.test(code) ? code : null;
}
