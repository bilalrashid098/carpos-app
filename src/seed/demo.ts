/** Printed in `src/seed/README.md`. Change both together. */
export const demoShop = {
  name: 'Rashid Autos',
  city: 'Karachi',
  code: 'RASH',
  openingFloat: 0,
  adminName: 'Owner',
  adminEmail: 'owner@rashid.test',
  adminPassword: 'rashid-admin',
  operatorName: 'Counter',
  operatorPin: '1234',
  mechanicName: 'Rashid',
  shopShareBps: 3000,
} as const;

export const demoProducts = [
  {
    name: 'floor mats',
    catalogPrice: 4500,
    cost: 2800,
    qty: 10,
    unit: 'pc',
  },
  {
    name: 'LED strip',
    catalogPrice: 1800,
    cost: 1100,
    qty: 10,
    unit: 'pc',
  },
] as const;

export type DemoProduct = (typeof demoProducts)[number];
