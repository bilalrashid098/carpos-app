import type {
  BasisPoints,
  CloseStatus,
  DayKey,
  HandshakeDirection,
  Id,
  PercentMode,
  Rupees,
} from './common';
import type { OpenJobSummary } from './jobs';

export type LabourClose = {
  id: Id | null;
  mechanicId: Id;
  mechanicName: string;
  dayKey: DayKey;
  status: CloseStatus;
  percentMode: PercentMode;
  overrideBps: BasisPoints | null;
  labourTotal: Rupees;
  labourKeep: Rupees;
  shopShare: Rupees;
  outsideHePaid: Rupees;
  takeHome: Rupees;
  pocketPrefilled: Rupees;
  pocketAdjusted: Rupees | null;
  pocketDifference: Rupees;
  direction: HandshakeDirection;
  amount: Rupees;
  sentence: string;
  previousSentences: string[];
  priorBalance: Rupees;
  shopCash: Rupees;
  openCars: OpenJobSummary[];
  jobIds: Id[];
};

export type SaveLabourCloseRequest = {
  pocketAdjusted: Rupees;
  overrideBps?: BasisPoints | null;
  lock: boolean;
};

export type LabourCloseListItem = {
  mechanicId: Id;
  mechanicName: string;
  status: CloseStatus;
  sentence: string | null;
};
