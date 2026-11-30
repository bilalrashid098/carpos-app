import type { Id, IsoInstant, Role } from './common';
import type { Shop } from './shops';

export type AdminLoginRequest =
  { email: string; password: string } | { phone: string; password: string };

export type OperatorLoginRequest = {
  shopCode: string;
  pin: string;
};

export type SessionUser = {
  id: Id;
  name: string;
  email: string | null;
  phone: string | null;
};

export type SessionShop = Pick<
  Shop,
  | 'id'
  | 'name'
  | 'city'
  | 'code'
  | 'status'
  | 'trialEndsAt'
  | 'paidThrough'
  | 'rentPlan'
  | 'openingFloat'
>;

export type BooksBanner = {
  shopId: Id;
  shopName: string;
  expiresAt: IsoInstant;
};

export type MeResponse = {
  user: SessionUser;
  role: Role;
  shop: SessionShop | null;
  books: BooksBanner | null;
};
