import { readFileSync } from 'node:fs';
import {
  expectedDrawer,
  handshake,
  lineProfit,
  mechanicLabourKeep,
  pocketPrefill,
  rashidDayFixturePath,
  shopShareOfLabour,
  type ExpectedDrawerInput,
  type OutsideLine,
  type StockLine,
} from './index';

type FixtureStockLine = StockLine & {
  name: string;
  catalogPrice?: number;
  profit: number;
};

type FixtureOutsideLine = OutsideLine & {
  name: string;
  from: string;
  paidBy: 'shop' | 'mechanic';
  profit: number;
};

type FixtureLine = FixtureStockLine | FixtureOutsideLine;

type FixtureCar = {
  plate: string;
  labour: number;
  parts: number;
  bill: number;
  cashShop: number;
  cashMechanic: number;
  lines: FixtureLine[];
};

type RashidDay = {
  mechanicName: string;
  shopShareBps: number;
  openingFloat: number;
  outsideShopPaid: number;
  outsideHePaid: number;
  laterReturnRefunds: number;
  lockedVoidRefunds: number;
  pocket: number;
  cars: FixtureCar[];
  stillOpen: { plate: string };
  figures: {
    bills: number;
    labour: number;
    keep: number;
    shopShare: number;
    partsSales: number;
    partsProfit: number;
    partsProfitLines: number[];
    shopEarnings: number;
    pocket: number;
    sentence: string;
    hanif: number;
    drawer: number;
    balancesAdded: number;
  };
};

function loadDay(): RashidDay {
  const parsed: unknown = JSON.parse(
    readFileSync(rashidDayFixturePath, 'utf8'),
  ) as unknown;
  return parsed as RashidDay;
}

function labourTotals(day: RashidDay): {
  labour: number;
  shopShare: number;
  keep: number;
} {
  return day.cars.reduce(
    (totals, car) => ({
      labour: totals.labour + car.labour,
      shopShare:
        totals.shopShare + shopShareOfLabour(car.labour, day.shopShareBps),
      keep: totals.keep + mechanicLabourKeep(car.labour, day.shopShareBps),
    }),
    { labour: 0, shopShare: 0, keep: 0 },
  );
}

function lineProfits(day: RashidDay): number[] {
  return day.cars.flatMap((car) =>
    car.lines.map((line) =>
      line.kind === 'stock'
        ? lineProfit({
            kind: 'stock',
            unitPrice: line.unitPrice,
            cost: line.cost,
            qty: line.qty,
          })
        : lineProfit({
            kind: 'outside',
            charge: line.charge,
            paid: line.paid,
          }),
    ),
  );
}

function partsSales(day: RashidDay): number {
  return day.cars.reduce(
    (sum, car) =>
      sum +
      car.lines.reduce(
        (lineSum, line) =>
          lineSum +
          (line.kind === 'stock' ? line.unitPrice * line.qty : line.charge),
        0,
      ),
    0,
  );
}

function markedDrawer(day: RashidDay, mechanicTakeHome: number): number {
  const input: ExpectedDrawerInput = {
    openingFloat: day.openingFloat,
    bills: day.figures.bills,
    outsideShopPaid: day.outsideShopPaid,
    mechanicTakeHome,
    laterReturnRefunds: day.laterReturnRefunds,
    lockedVoidRefunds: day.lockedVoidRefunds,
  };
  return expectedDrawer(input);
}

describe('Rashid day', () => {
  const day = loadDay();

  it('matches the fixture figures, including parts profit 1200 + 1500 + 700', () => {
    expect(day.shopShareBps).toBe(3000);
    expect(day.stillOpen.plate).toBe('LES-100');
    expect(day.cars.map((car) => car.plate)).not.toContain('LES-100');

    for (const car of day.cars) {
      expect(car.parts + car.labour).toBe(car.bill);
      expect(car.cashShop + car.cashMechanic).toBe(car.bill);
      expect(
        shopShareOfLabour(car.labour, day.shopShareBps) +
          mechanicLabourKeep(car.labour, day.shopShareBps),
      ).toBe(car.labour);
    }

    const labour = labourTotals(day);
    expect(labour).toEqual({
      labour: day.figures.labour,
      shopShare: day.figures.shopShare,
      keep: day.figures.keep,
    });
    expect(labour).toEqual({ labour: 4500, shopShare: 1350, keep: 3150 });

    const profits = lineProfits(day);
    expect(profits).toEqual([1200, 1500, 700]);
    expect(profits).toEqual(day.figures.partsProfitLines);
    expect(profits.reduce((sum, profit) => sum + profit, 0)).toBe(3400);
    expect(profits.reduce((sum, profit) => sum + profit, 0)).toBe(
      day.figures.partsProfit,
    );
    expect(
      day.cars.flatMap((car) => car.lines.map((line) => line.profit)),
    ).toEqual(profits);

    expect(day.cars.reduce((sum, car) => sum + car.bill, 0)).toBe(19800);
    expect(day.cars.reduce((sum, car) => sum + car.bill, 0)).toBe(
      day.figures.bills,
    );
    expect(partsSales(day)).toBe(15300);
    expect(partsSales(day)).toBe(day.figures.partsSales);
    expect(day.figures.shopEarnings).toBe(
      day.figures.partsProfit + day.figures.shopShare,
    );
    expect(day.figures.shopEarnings).toBe(4750);
    expect(day.figures.balancesAdded).toBe(0);
    expect(day.outsideHePaid).toBe(0);
    expect(day.outsideShopPaid).toBe(8000);
    expect(day.figures.hanif).toBe(8000);

    const takeHome = labour.keep + day.outsideHePaid;
    expect(pocketPrefill(day.cars)).toBe(3300);
    expect(pocketPrefill(day.cars)).toBe(day.figures.pocket);
    expect(handshake(day.mechanicName, takeHome, day.pocket)).toEqual({
      direction: 'gives',
      amount: 150,
      sentence: 'Rashid gives you Rs 150',
    });
    expect(handshake(day.mechanicName, takeHome, day.pocket).sentence).toBe(
      day.figures.sentence,
    );
    expect(markedDrawer(day, takeHome)).toBe(8650);
    expect(markedDrawer(day, takeHome)).toBe(day.figures.drawer);
  });

  it('pocket 0 yields "Pay Rashid Rs 3,150" and drawer 8650', () => {
    const takeHome = labourTotals(day).keep + day.outsideHePaid;
    expect(handshake(day.mechanicName, takeHome, 0)).toEqual({
      direction: 'pay',
      amount: 3150,
      sentence: 'Pay Rashid Rs 3,150',
    });
    expect(markedDrawer(day, takeHome)).toBe(8650);
  });

  it('pocket 8000 yields "Rashid gives you Rs 4,850" and drawer 8650', () => {
    const takeHome = labourTotals(day).keep + day.outsideHePaid;
    expect(handshake(day.mechanicName, takeHome, 8000)).toEqual({
      direction: 'gives',
      amount: 4850,
      sentence: 'Rashid gives you Rs 4,850',
    });
    expect(markedDrawer(day, takeHome)).toBe(8650);
  });

  it('derived: he paid the 8000 himself, shop outside cash is 0, take-home is 11150, drawer is still 8650', () => {
    const takeHome = labourTotals(day).keep + day.figures.hanif;
    expect(day.outsideHePaid).toBe(0);
    expect(takeHome).toBe(11150);
    expect(
      expectedDrawer({
        openingFloat: day.openingFloat,
        bills: day.figures.bills,
        outsideShopPaid: 0,
        mechanicTakeHome: takeHome,
        laterReturnRefunds: day.laterReturnRefunds,
        lockedVoidRefunds: day.lockedVoidRefunds,
      }),
    ).toBe(8650);
    expect(day.figures.drawer).toBe(8650);
  });
});

describe('shop share', () => {
  it('rounds half up on a single bill, and the two sides sum to its labour', () => {
    expect(shopShareOfLabour(1, 5000)).toBe(1);
    expect(mechanicLabourKeep(1, 5000)).toBe(0);
    expect(shopShareOfLabour(1, 5000) + mechanicLabourKeep(1, 5000)).toBe(1);

    expect(shopShareOfLabour(5, 5000)).toBe(3);
    expect(mechanicLabourKeep(5, 5000)).toBe(2);
    expect(shopShareOfLabour(5, 5000) + mechanicLabourKeep(5, 5000)).toBe(5);

    expect(shopShareOfLabour(1, 4999)).toBe(0);
    expect(mechanicLabourKeep(1, 4999)).toBe(1);
    expect(shopShareOfLabour(1, 4999) + mechanicLabourKeep(1, 4999)).toBe(1);
  });

  it('applies the share on each bill, then sums', () => {
    const perBill = shopShareOfLabour(1, 5000) + shopShareOfLabour(1, 5000);
    expect(perBill).toBe(2);
    expect(shopShareOfLabour(2, 5000)).toBe(1);
  });
});

describe('pocket prefill', () => {
  it('uses shop cash, mechanic cash, and a split', () => {
    expect(pocketPrefill([{ cashShop: 16500, cashMechanic: 0 }])).toBe(0);
    expect(pocketPrefill([{ cashShop: 0, cashMechanic: 3300 }])).toBe(3300);
    expect(pocketPrefill([{ cashShop: 1000, cashMechanic: 500 }])).toBe(500);
  });
});

describe('line profit', () => {
  it('multiplies a stock line by quantity', () => {
    expect(
      lineProfit({ kind: 'stock', unitPrice: 100, cost: 40, qty: 3 }),
    ).toBe(180);
  });
});

describe('handshake', () => {
  it('is even when the pocket matches take-home', () => {
    expect(handshake('Rashid', 3150, 3150)).toEqual({
      direction: 'even',
      amount: 0,
      sentence: 'Even. No cash changes hands.',
    });
  });
});
