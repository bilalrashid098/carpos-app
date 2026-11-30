import type { DayKey, Rupees } from './common';

export type SixNumbers = {
  partsSales: Rupees;
  partsProfit: Rupees;
  shopShareEarned: Rupees;
  balancesAddedToday: Rupees;
  stillOnOpenCars: Rupees;
};

export type DrawerCash = {
  expected: Rupees;
  counted: Rupees | null;
  difference: Rupees | null;
};

export type TodayReport = SixNumbers & {
  dayKey: DayKey;
  locked: boolean;
  cashInDrawer: DrawerCash;
};
