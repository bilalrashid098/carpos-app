import type { DayKey, Id, OutsidePaidBy, Rupees } from './common';
import type { AdminOutsideLine } from './jobs';

export type AddOutsideLineRequest = {
  name: string;
  from: string;
  paid: Rupees;
  charge: Rupees;
  paidBy: OutsidePaidBy;
  clientLineId: string;
};

export type OutsideLinesQuery = {
  /** Omitted means the last 7 days. */
  days?: number;
};

export type OutsideLineRow = AdminOutsideLine & {
  jobId: Id;
  plateDisplay: string | null;
};

export type LastOutsideFrom = {
  from: string | null;
  dayKey: DayKey;
};
