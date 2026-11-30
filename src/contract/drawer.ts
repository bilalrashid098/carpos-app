import type { DayKey, Id, IsoInstant, Rupees } from './common';
import type { SixNumbers } from './reports';

export type CountDrawerRequest = {
  counted: Rupees;
  confirm: true;
  note?: string;
};

export type DrawerCount = SixNumbers & {
  id: Id;
  dayKey: DayKey;
  openingFloat: Rupees;
  expected: Rupees;
  counted: Rupees;
  difference: Rupees;
  note: string | null;
  countedAt: IsoInstant;
};

export type MechanicStillOpen = {
  id: Id;
  name: string;
};

export type OpenDrawer = {
  locked: false;
  dayKey: DayKey;
  expected: Rupees;
  mechanicsStillOpen: MechanicStillOpen[];
};

export type LockedDrawer = {
  locked: true;
  count: DrawerCount;
};

export type DrawerView = OpenDrawer | LockedDrawer;
