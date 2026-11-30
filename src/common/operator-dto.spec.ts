import type {
  OperatorHistoryRow,
  OperatorJob,
  OperatorProduct,
} from '../contract';

const job: OperatorJob = {
  id: 'job-1',
  plateDisplay: 'LEA-1234',
  mechanicId: 'mechanic-1',
  mechanicName: 'Rashid',
  status: 'open',
  customerId: null,
  printedName: 'Ali',
  phone: '923001234567',
  labour: 3000,
  cashShop: 0,
  cashMechanic: 0,
  paidAt: null,
  dayKey: null,
  closeId: null,
  partsTotal: 13500,
  bill: 16500,
  updatedAt: '2026-06-15T12:00:00.000Z',
  lines: [
    {
      id: 'line-1',
      kind: 'stock',
      productId: 'product-1',
      name: 'Floor mats',
      qty: 1,
      unitPrice: 4000,
      clientLineId: 'client-1',
      savedAt: '2026-06-15T12:00:00.000Z',
      dayKey: '2026-06-15',
    },
    {
      id: 'line-2',
      kind: 'outside',
      name: 'Android player',
      qty: 1,
      outsideCharge: 9500,
      outsidePaidBy: 'shop',
      clientLineId: 'client-2',
      savedAt: '2026-06-15T12:00:00.000Z',
      dayKey: '2026-06-15',
    },
  ],
};

const product: OperatorProduct = {
  id: 'product-1',
  name: 'Floor mats',
  qty: 4,
  sellPrice: 4500,
  unit: 'set',
  barcode: 'MATS',
};

const history: OperatorHistoryRow = {
  jobId: 'job-1',
  dayKey: '2026-06-15',
  plateDisplay: 'LEA-1234',
  printedName: 'Ali',
  phone: '923001234567',
  labour: 3000,
  bill: 16500,
  parts: [{ name: 'Floor mats', qty: 1, unitPrice: 4000 }],
};

const samples = [job, product, history];

const forbidden = [
  'cost',
  'profit',
  'shopshare',
  'shopsharebps',
  'shopsharebpssnapshot',
  'outsidepaid',
  'outsidefrom',
  'labourkeep',
  'unitcost',
];

function keysOf(value: unknown, found: string[]): void {
  if (Array.isArray(value)) {
    for (const item of value) {
      keysOf(item, found);
    }
    return;
  }
  if (value && typeof value === 'object') {
    for (const [key, child] of Object.entries(value)) {
      found.push(key);
      keysOf(child, found);
    }
  }
}

describe('operator DTO samples', () => {
  it('has no cost, profit, shop share, outside paid, or other shop name', () => {
    const keys: string[] = [];
    for (const sample of samples) {
      keysOf(sample, keys);
    }
    const leaked = keys.filter((key) => forbidden.includes(key.toLowerCase()));
    expect(leaked).toEqual([]);
  });
});
