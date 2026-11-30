import type {
  DayKey,
  Id,
  IsoInstant,
  RentPlan,
  Rupees,
  ShopStatus,
} from './common';

export type Shop = {
  id: Id;
  name: string;
  city: string;
  code: string;
  status: ShopStatus;
  trialEndsAt: IsoInstant;
  paidThrough: DayKey | null;
  rentPlan: RentPlan | null;
  openingFloat: Rupees;
  lastSaleAt: IsoInstant | null;
};

export type ShopListItem = Pick<
  Shop,
  'id' | 'name' | 'city' | 'status' | 'lastSaleAt'
>;

export type CreateShopRequest = {
  name: string;
  city: string;
  code: string;
};

export type UpdateShopRequest = {
  name?: string;
  city?: string;
  code?: string;
};

export type MarkPaidRequest = {
  rentPlan: RentPlan;
};

export type OpenBooksRequest = {
  reason: string;
};

export type ShopSettings = {
  code: string;
  openingFloat: Rupees;
};

export type UpdateShopSettingsRequest = {
  openingFloat: Rupees;
};
