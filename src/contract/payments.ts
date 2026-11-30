import type { CashSide, DayKey, Id, Rupees } from './common';

export type PayJobRequest = {
  phone: string;
  printedName: string;
  labour: Rupees;
  cashShop: Rupees;
  cashMechanic: Rupees;
  clientPaymentId: string;
};

export type PaymentResult = {
  jobId: Id;
  clientPaymentId: string;
  status: 'paid';
  dayKey: DayKey;
  bill: Rupees;
  cashShop: Rupees;
  cashMechanic: Rupees;
  printedName: string;
  phone: string;
};

export type CorrectLabourRequest = {
  labour: Rupees;
  side?: CashSide;
};

export type LabourCorrection = {
  jobId: Id;
  labour: Rupees;
  cashShop: Rupees;
  cashMechanic: Rupees;
  bill: Rupees;
};
