import type { Id, Role } from './common';

export type User = {
  id: Id;
  shopId: Id | null;
  role: Role;
  name: string;
  email: string | null;
  phone: string | null;
  active: boolean;
};

export type CreateShopAdminRequest = {
  name: string;
  password: string;
} & ({ email: string; phone?: string } | { phone: string; email?: string });

export type CreateOperatorRequest = {
  name: string;
  pin: string;
};

export type SetOperatorPinRequest = {
  pin: string;
};

export type UpdateOperatorRequest = {
  active: boolean;
};
