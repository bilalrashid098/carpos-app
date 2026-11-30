import type { DayKey, Id, ReturnMode, Rupees } from './common';

export type CreateReturnRequest = {
  jobId: Id;
  lineId: Id;
  qty: number;
};

export type ReturnRecord = {
  id: Id;
  jobId: Id;
  lineId: Id;
  qty: number;
  refund: Rupees;
  effectDay: DayKey;
  mode: ReturnMode;
};

export type CreateVoidRequest = {
  jobId: Id;
  note?: string;
};

export type VoidResult = {
  jobId: Id;
  effectDay: DayKey;
  refund: Rupees;
  partsRefund: Rupees;
  profitReversed: Rupees;
  labourKeepClawback: Rupees;
  mode: ReturnMode;
  note: string | null;
};
