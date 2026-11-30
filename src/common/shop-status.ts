import { addKarachiMonths, karachiDay } from '../canonical';
import {
  rentPlan,
  shopStatus,
  type RentPlan,
  type ShopStatus,
} from '../contract';
import { AppError } from './app-error';

export type ShopClock = {
  status: ShopStatus;
  trialEndsAt: Date;
  paidThrough: string | null;
};

const PLAN_MONTHS: Record<RentPlan, number> = {
  [rentPlan.monthly]: 1,
  [rentPlan.yearly]: 12,
  [rentPlan.intro]: 6,
};

export const TRIAL_MS = 14 * 24 * 60 * 60 * 1000;

function paidCurrent(paidThrough: string | null, today: string): boolean {
  return paidThrough !== null && paidThrough >= today;
}

/**
 * The next shop request moves a shop to `past_due`. It does not start a paid
 * period and it does not clear a suspension.
 */
export function settleShopStatus(shop: ShopClock, now: Date): ShopStatus {
  if (shop.status === shopStatus.suspended) {
    return shopStatus.suspended;
  }

  const today = karachiDay(now);
  const trialOver = now.getTime() >= shop.trialEndsAt.getTime();
  const paidMissingOrPast = !paidCurrent(shop.paidThrough, today);

  if (shop.status === shopStatus.trial && trialOver && paidMissingOrPast) {
    return shopStatus.past_due;
  }

  if (shop.status === shopStatus.active && paidMissingOrPast) {
    return shopStatus.past_due;
  }

  return shop.status;
}

/** `reactivate` from suspended. Leftover trial days are not added onto a payment. */
export function statusAfterReactivate(
  shop: Pick<ShopClock, 'trialEndsAt' | 'paidThrough'>,
  now: Date,
): ShopStatus {
  const today = karachiDay(now);
  const trialLive = now.getTime() < shop.trialEndsAt.getTime();
  if (shop.paidThrough === null && trialLive) {
    return shopStatus.trial;
  }
  if (paidCurrent(shop.paidThrough, today)) {
    return shopStatus.active;
  }
  return shopStatus.past_due;
}

/** Period end from today. Trial days left are not included. */
export function paidThroughFor(plan: RentPlan, now: Date): string {
  return karachiDay(addKarachiMonths(now, PLAN_MONTHS[plan]));
}

export function assertCanWrite(shop: { status: ShopStatus }): void {
  if (shop.status === shopStatus.suspended) {
    throw new AppError(403, 'SHOP_SUSPENDED');
  }
}

/** Opening a job, adding a line, or taking payment. */
export function assertCanWriteBill(shop: { status: ShopStatus }): void {
  assertCanWrite(shop);
  if (shop.status === shopStatus.past_due) {
    throw new AppError(403, 'NEW_BILLS_STOPPED');
  }
}
