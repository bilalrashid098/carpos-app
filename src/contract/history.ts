import type { BasisPoints, DayKey, Id, Role, Rupees } from './common';

export type HistoryQuery = {
  phone?: string;
  plate?: string;
};

export type OperatorHistoryPart = {
  name: string;
  qty: number;
  unitPrice: Rupees;
};

export type AdminHistoryPart = OperatorHistoryPart & {
  cost: Rupees | null;
  profit: Rupees;
  outsideFrom: string | null;
  outsidePaid: Rupees | null;
};

type HistoryRowBase = {
  jobId: Id;
  dayKey: DayKey;
  plateDisplay: string | null;
  printedName: string | null;
  phone: string | null;
  labour: Rupees;
  bill: Rupees;
};

export type OperatorHistoryRow = HistoryRowBase & {
  parts: OperatorHistoryPart[];
};

export type AdminHistoryRow = HistoryRowBase & {
  parts: AdminHistoryPart[];
  shopShareBpsSnapshot: BasisPoints | null;
  shopShare: Rupees;
};

export type HistoryForRole<R extends Role> = R extends 'operator'
  ? OperatorHistoryRow
  : AdminHistoryRow;
