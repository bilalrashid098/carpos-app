import { join } from 'node:path';

/** Worked Rashid day. Callers read this file. These functions do not. */
export const rashidDayFixturePath = join(
  __dirname,
  '..',
  '..',
  'fixtures',
  'rashid-day.json',
);

function assertNonNegativeInteger(value: number, label: string): void {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new TypeError(`${label} must be a non-negative integer`);
  }
}

/** Round `numerator / denominator` half up. Both arguments are non-negative. */
function roundHalfUp(numerator: number, denominator: number): number {
  const quotient = Math.trunc(numerator / denominator);
  const remainder = numerator % denominator;
  if (remainder * 2 >= denominator) {
    return quotient + 1;
  }
  return quotient;
}

/** Shop share of one bill's labour, in rupees. 3000 basis points is 30%. */
export function shopShareOfLabour(
  labour: number,
  shopShareBps: number,
): number {
  assertNonNegativeInteger(labour, 'labour');
  assertNonNegativeInteger(shopShareBps, 'shopShareBps');
  if (shopShareBps > 10_000) {
    throw new TypeError('shopShareBps must be at most 10000');
  }
  return roundHalfUp(labour * shopShareBps, 10_000);
}

/** Labour minus the shop share, so the two sides sum to the labour. */
export function mechanicLabourKeep(
  labour: number,
  shopShareBps: number,
): number {
  return labour - shopShareOfLabour(labour, shopShareBps);
}

export type HandshakeDirection = 'gives' | 'pay' | 'even';

export type Handshake = {
  direction: HandshakeDirection;
  amount: number;
  sentence: string;
};

function formatRupees(amount: number): string {
  return String(amount).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/**
 * `diff` is pocket minus take-home.
 * Positive: he gives that cash to the shop. Negative: the shop pays him.
 */
export function handshake(
  name: string,
  takeHome: number,
  pocket: number,
): Handshake {
  assertNonNegativeInteger(takeHome, 'takeHome');
  assertNonNegativeInteger(pocket, 'pocket');
  const diff = pocket - takeHome;
  if (diff > 0) {
    return {
      direction: 'gives',
      amount: diff,
      sentence: `${name} gives you Rs ${formatRupees(diff)}`,
    };
  }
  if (diff < 0) {
    const amount = -diff;
    return {
      direction: 'pay',
      amount,
      sentence: `Pay ${name} Rs ${formatRupees(amount)}`,
    };
  }
  return {
    direction: 'even',
    amount: 0,
    sentence: 'Even. No cash changes hands.',
  };
}

export type ExpectedDrawerInput = {
  openingFloat: number;
  bills: number;
  outsideShopPaid: number;
  mechanicTakeHome: number;
  laterReturnRefunds: number;
  lockedVoidRefunds: number;
};

/** Expected cash in the drawer. Pocket is not an input. */
export function expectedDrawer(input: ExpectedDrawerInput): number {
  assertNonNegativeInteger(input.openingFloat, 'openingFloat');
  assertNonNegativeInteger(input.bills, 'bills');
  assertNonNegativeInteger(input.outsideShopPaid, 'outsideShopPaid');
  assertNonNegativeInteger(input.mechanicTakeHome, 'mechanicTakeHome');
  assertNonNegativeInteger(input.laterReturnRefunds, 'laterReturnRefunds');
  assertNonNegativeInteger(input.lockedVoidRefunds, 'lockedVoidRefunds');
  return (
    input.openingFloat +
    input.bills -
    input.outsideShopPaid -
    input.mechanicTakeHome -
    input.laterReturnRefunds -
    input.lockedVoidRefunds
  );
}

export type PocketCar = {
  cashShop: number;
  cashMechanic: number;
};

/**
 * Cash he is already holding. Shop-held cash adds nothing.
 * A split adds his side only.
 */
export function pocketPrefill(cars: readonly PocketCar[]): number {
  return cars.reduce((sum, car) => {
    assertNonNegativeInteger(car.cashShop, 'cashShop');
    assertNonNegativeInteger(car.cashMechanic, 'cashMechanic');
    return sum + car.cashMechanic;
  }, 0);
}

export type StockLine = {
  kind: 'stock';
  unitPrice: number;
  cost: number;
  qty: number;
};

export type OutsideLine = {
  kind: 'outside';
  charge: number;
  paid: number;
};

/** Stock profit is (unit price - cost) * qty. Outside profit is charge minus paid. */
export function lineProfit(line: StockLine | OutsideLine): number {
  if (line.kind === 'stock') {
    assertNonNegativeInteger(line.unitPrice, 'unitPrice');
    assertNonNegativeInteger(line.cost, 'cost');
    assertNonNegativeInteger(line.qty, 'qty');
    return (line.unitPrice - line.cost) * line.qty;
  }
  assertNonNegativeInteger(line.charge, 'charge');
  assertNonNegativeInteger(line.paid, 'paid');
  return line.charge - line.paid;
}
