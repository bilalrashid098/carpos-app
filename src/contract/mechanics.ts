import type { BasisPoints, Id, Rupees } from './common';

export type Mechanic = {
  id: Id;
  name: string;
  shopShareBps: BasisPoints;
  active: boolean;
  balance: Rupees;
};

export type CreateMechanicRequest = {
  name: string;
  shopShareBps: BasisPoints;
};

export type UpdateMechanicRequest = {
  name?: string;
  shopShareBps?: BasisPoints;
  active?: boolean;
};
