import type {
  BasisPoints,
  DayKey,
  Id,
  IsoInstant,
  JobStatus,
  OutsidePaidBy,
  Role,
  Rupees,
} from './common';

export type OpenJobSummary = {
  id: Id;
  plateDisplay: string | null;
  mechanicId: Id | null;
  mechanicName: string | null;
  itemCount: number;
  partsTotal: Rupees;
  updatedAt: IsoInstant;
};

export type OperatorStockLine = {
  id: Id;
  kind: 'stock';
  productId: Id;
  name: string;
  qty: number;
  unitPrice: Rupees;
  clientLineId: string;
  savedAt: IsoInstant;
  dayKey: DayKey;
};

export type OperatorOutsideLine = {
  id: Id;
  kind: 'outside';
  name: string;
  qty: number;
  outsideCharge: Rupees;
  outsidePaidBy: OutsidePaidBy;
  clientLineId: string;
  savedAt: IsoInstant;
  dayKey: DayKey;
};

export type OperatorJobLine = OperatorStockLine | OperatorOutsideLine;

export type AdminStockLine = {
  id: Id;
  kind: 'stock';
  productId: Id;
  name: string;
  qty: number;
  catalogPrice: Rupees;
  unitPrice: Rupees;
  cost: Rupees;
  profit: Rupees;
  clientLineId: string;
  savedAt: IsoInstant;
  dayKey: DayKey;
};

export type AdminOutsideLine = {
  id: Id;
  kind: 'outside';
  name: string;
  qty: number;
  outsideFrom: string;
  outsidePaid: Rupees;
  outsideCharge: Rupees;
  outsidePaidBy: OutsidePaidBy;
  profit: Rupees;
  clientLineId: string;
  savedAt: IsoInstant;
  dayKey: DayKey;
};

export type AdminJobLine = AdminStockLine | AdminOutsideLine;

type JobBase = {
  id: Id;
  plateDisplay: string | null;
  mechanicId: Id | null;
  mechanicName: string | null;
  status: JobStatus;
  customerId: Id | null;
  printedName: string | null;
  phone: string | null;
  labour: Rupees;
  cashShop: Rupees;
  cashMechanic: Rupees;
  paidAt: IsoInstant | null;
  dayKey: DayKey | null;
  closeId: Id | null;
  partsTotal: Rupees;
  bill: Rupees;
  updatedAt: IsoInstant;
};

export type OperatorJob = JobBase & {
  lines: OperatorJobLine[];
};

export type AdminJob = JobBase & {
  shopShareBpsSnapshot: BasisPoints | null;
  shopShare: Rupees | null;
  labourKeep: Rupees | null;
  lines: AdminJobLine[];
};

export type JobForRole<R extends Role> = R extends 'operator'
  ? OperatorJob
  : AdminJob;

export type OpenJobRequest = {
  plate?: string;
};

export type OpenJobResult = {
  jobId: Id;
  plateDisplay: string | null;
  resumed: boolean;
};

export type SetJobMechanicRequest = {
  mechanicId: Id | null;
};

export type AddStockLineRequest = {
  productId: Id;
  qty: number;
  clientLineId: string;
};

export type AddLineResult = {
  lineId: Id;
  clientLineId: string;
};

export type UpdateLineQtyRequest = {
  qty: number;
};

export type UpdateLinePriceRequest = {
  unitPrice: Rupees;
};

export type LineUpdateResult = {
  lineId: Id;
  qty: number;
  unitPrice: Rupees;
};
