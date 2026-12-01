/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-argument */
import { INestApplication } from '@nestjs/common';
import { getModelToken } from '@nestjs/mongoose';
import type { MongoMemoryReplSet } from 'mongodb-memory-server';
import { Model } from 'mongoose';
import request from 'supertest';
import { createApp } from '../src/create-app';
import { hashSecret } from '../src/common/passwords';
import { role } from '../src/contract';
import { karachiDay } from '../src/canonical';
import { Customer, DrawerCount, Job, Product, User } from '../src/database';
import { startMemoryReplSet } from './support/memory-replset';

describe('payment e2e', () => {
  let replSet: MongoMemoryReplSet | undefined;
  let app: INestApplication | undefined;
  let adminCookie = '';
  let operatorCookie = '';
  let otherCookie = '';
  let shopId = '';

  beforeAll(async () => {
    replSet = await startMemoryReplSet();
    process.env.MONGO_URI = replSet.getUri();
    process.env.COOKIE_SECRET = 'e2e-cookie-secret';
    app = await createApp();
    await app.init();
    const users = app.get<Model<User>>(getModelToken(User.name));
    await users.create({
      shopId: null,
      role: role.super_admin,
      name: 'Super',
      email: 'super@carpos.test',
      phone: null,
      passwordHash: await hashSecret('super-password'),
      pinHash: null,
      active: true,
    });

    const server = app.getHttpServer();
    const superLogin = await request(server)
      .post('/api/auth/admin/login')
      .send({ email: 'super@carpos.test', password: 'super-password' });
    const superCookie = sessionOf(cookieOf(superLogin.headers['set-cookie']));

    const shop = await request(server)
      .post('/api/shops')
      .set('Cookie', superCookie)
      .send({ name: 'Rashid Autos', city: 'Karachi', code: 'RASH' });
    shopId = String(shop.body.id);
    await request(server)
      .post(`/api/shops/${shopId}/admins`)
      .set('Cookie', superCookie)
      .send({
        name: 'Amina',
        email: 'amina@shop.test',
        password: 'admin-password',
      });
    const adminLogin = await request(server)
      .post('/api/auth/admin/login')
      .send({ email: 'amina@shop.test', password: 'admin-password' });
    adminCookie = sessionOf(cookieOf(adminLogin.headers['set-cookie']));

    await request(server)
      .post('/api/operators')
      .set('Cookie', adminCookie)
      .send({ name: 'Counter', pin: '2468' });
    const operatorLogin = await request(server)
      .post('/api/auth/operator/login')
      .send({ shopCode: 'RASH', pin: '2468' });
    operatorCookie = sessionOf(cookieOf(operatorLogin.headers['set-cookie']));

    const other = await request(server)
      .post('/api/shops')
      .set('Cookie', superCookie)
      .send({ name: 'Other Autos', city: 'Karachi', code: 'OTHR' });
    await request(server)
      .post(`/api/shops/${other.body.id}/admins`)
      .set('Cookie', superCookie)
      .send({
        name: 'Bilal',
        email: 'bilal@other.test',
        password: 'other-password',
      });
    const otherLogin = await request(server)
      .post('/api/auth/admin/login')
      .send({ email: 'bilal@other.test', password: 'other-password' });
    otherCookie = sessionOf(cookieOf(otherLogin.headers['set-cookie']));
  });

  afterAll(async () => {
    await app?.close();
    delete process.env.MONGO_URI;
    await replSet?.stop();
  });

  it('pays a car and looks it up by phone or plate', async () => {
    const server = app!.getHttpServer();
    const product = await createProduct(
      server,
      adminCookie,
      'Floor mats',
      4500,
    );
    await receive(server, adminCookie, product, 4, 2800);
    const mechanicId = await createMechanic(
      server,
      adminCookie,
      'Rashid',
      3000,
    );
    const jobId = await openJob(server, operatorCookie, 'LEA-1234');
    await setMechanic(server, operatorCookie, jobId, mechanicId);
    const line = await request(server)
      .post(`/api/jobs/${jobId}/lines`)
      .set('Cookie', operatorCookie)
      .send({ productId: product, qty: 1, clientLineId: 'pay-mats' });
    expect(line.status).toBe(201);

    const paid = await request(server)
      .post(`/api/jobs/${jobId}/payment`)
      .set('Cookie', operatorCookie)
      .send({
        phone: '03001234567',
        printedName: 'Ali',
        labour: 500,
        cashShop: 5000,
        cashMechanic: 0,
        clientPaymentId: 'pay-lea',
      });
    expect(paid.status).toBe(201);
    expect(paid.body).toMatchObject({
      jobId,
      clientPaymentId: 'pay-lea',
      status: 'paid',
      bill: 5000,
      cashShop: 5000,
      cashMechanic: 0,
      printedName: 'Ali',
      phone: '923001234567',
    });

    const byLocal = await request(server)
      .get('/api/history')
      .query({ phone: '0300 1234567' })
      .set('Cookie', operatorCookie);
    const byCanonical = await request(server)
      .get('/api/history')
      .query({ phone: '923001234567' })
      .set('Cookie', adminCookie);
    const byPlate = await request(server)
      .get('/api/history')
      .query({ plate: 'lea 1234' })
      .set('Cookie', operatorCookie);
    expect(byLocal.status).toBe(200);
    expect(byLocal.body).toEqual([
      expect.objectContaining({
        jobId,
        plateDisplay: 'LEA-1234',
        printedName: 'Ali',
        labour: 500,
        bill: 5000,
        parts: [{ name: 'Floor mats', qty: 1, unitPrice: 4500 }],
      }),
    ]);
    expect(byPlate.body).toEqual(byLocal.body);
    expectOperatorView(byLocal.body);
    expect(byCanonical.body[0].parts[0].cost).toBe(2800);
    expect(byCanonical.body[0].shopShareBpsSnapshot).toBe(3000);
    expect(byCanonical.body[0].shopShare).toBe(150);
  });

  it('merges phone formats and keeps the printed name', async () => {
    const server = app!.getHttpServer();
    const mechanicId = await createMechanic(server, adminCookie, 'Hanif', 3000);
    const first = await openJob(server, operatorCookie, 'PHN-1001');
    const second = await openJob(server, operatorCookie, 'PHN-1002');
    await setMechanic(server, operatorCookie, first, mechanicId);
    await setMechanic(server, operatorCookie, second, mechanicId);
    const one = await pay(server, operatorCookie, first, {
      phone: '03007654321',
      printedName: 'Sana',
      labour: 0,
      cashShop: 0,
      cashMechanic: 0,
      clientPaymentId: 'phone-1',
    });
    const two = await pay(server, operatorCookie, second, {
      phone: '923007654321',
      printedName: 'Sana Bibi',
      labour: 0,
      cashShop: 0,
      cashMechanic: 0,
      clientPaymentId: 'phone-2',
    });
    expect(one.status).toBe(201);
    expect(two.status).toBe(201);

    const customers = app!.get<Model<Customer>>(getModelToken(Customer.name));
    const rows = await customers.find({
      shopId,
      phoneCanonical: '923007654321',
    });
    expect(rows).toHaveLength(1);
    expect(rows[0]?.name).toBe('Sana');

    const renamed = await request(server)
      .patch(`/api/customers/${String(rows[0]?._id)}`)
      .set('Cookie', adminCookie)
      .send({ name: 'Sana Khan' });
    expect(renamed.status).toBe(200);
    expect(renamed.body.name).toBe('Sana Khan');

    const job = await request(server)
      .get(`/api/jobs/${first}`)
      .set('Cookie', adminCookie);
    expect(job.body.printedName).toBe('Sana');
    const history = await request(server)
      .get('/api/history')
      .query({ phone: '03007654321' })
      .set('Cookie', operatorCookie);
    expect(history.body).toEqual([
      expect.objectContaining({ printedName: 'Sana Bibi' }),
      expect.objectContaining({ printedName: 'Sana' }),
    ]);
  });

  it('keeps the snapshotted rate after the standing rate changes', async () => {
    const server = app!.getHttpServer();
    const mechanic = await request(server)
      .post('/api/mechanics')
      .set('Cookie', adminCookie)
      .send({ name: 'Snapshot', shopShareBps: 3000 });
    const jobId = await openJob(server, operatorCookie, 'SNP-3000');
    await setMechanic(server, operatorCookie, jobId, String(mechanic.body.id));
    const paid = await pay(server, operatorCookie, jobId, {
      phone: '03001112233',
      printedName: 'Rate',
      labour: 1000,
      cashShop: 1000,
      cashMechanic: 0,
      clientPaymentId: 'snap-1',
    });
    expect(paid.status).toBe(201);
    const changed = await request(server)
      .patch(`/api/mechanics/${mechanic.body.id}`)
      .set('Cookie', adminCookie)
      .send({ shopShareBps: 1000 });
    expect(changed.status).toBe(200);
    const job = await app!
      .get<Model<Job>>(getModelToken(Job.name))
      .findById(jobId);
    expect(job?.shopShareBpsSnapshot).toBe(3000);
    const history = await request(server)
      .get('/api/history')
      .query({ plate: 'SNP-3000' })
      .set('Cookie', adminCookie);
    expect(history.body[0].shopShareBpsSnapshot).toBe(3000);
    expect(history.body[0].shopShare).toBe(300);
  });

  it('moves shop cash when labour on a shop-held bill increases', async () => {
    const server = app!.getHttpServer();
    const mechanicId = await createMechanic(server, adminCookie, 'Cash', 3000);
    const jobId = await openJob(server, operatorCookie, 'CSH-1500');
    await setMechanic(server, operatorCookie, jobId, mechanicId);
    const paid = await pay(server, operatorCookie, jobId, {
      phone: '03004445566',
      printedName: 'Cash',
      labour: 1000,
      cashShop: 1000,
      cashMechanic: 0,
      clientPaymentId: 'cash-1',
    });
    expect(paid.status).toBe(201);
    const corrected = await request(server)
      .patch(`/api/jobs/${jobId}/labour`)
      .set('Cookie', adminCookie)
      .send({ labour: 1500 });
    expect(corrected.status).toBe(200);
    expect(corrected.body).toMatchObject({
      labour: 1500,
      cashShop: 1500,
      cashMechanic: 0,
      bill: 1500,
    });
    const denied = await request(server)
      .patch(`/api/jobs/${jobId}/labour`)
      .set('Cookie', operatorCookie)
      .send({ labour: 1600 });
    expect(denied.status).toBe(403);
  });

  it('moves shop cash when a paid line price changes', async () => {
    const server = app!.getHttpServer();
    const product = await createProduct(server, adminCookie, 'Price pad', 1000);
    await receive(server, adminCookie, product, 2, 400);
    const jobId = await openJob(server, operatorCookie, 'PRC-1000');
    const added = await request(server)
      .post(`/api/jobs/${jobId}/lines`)
      .set('Cookie', operatorCookie)
      .send({ productId: product, qty: 1, clientLineId: 'price-pad' });
    expect(added.status).toBe(201);
    const paid = await pay(server, operatorCookie, jobId, {
      phone: '03006667788',
      printedName: 'Price',
      labour: 0,
      cashShop: 1000,
      cashMechanic: 0,
      clientPaymentId: 'price-pad-pay',
    });
    expect(paid.status).toBe(201);
    const denied = await request(server)
      .patch(`/api/jobs/${jobId}/lines/${added.body.lineId}/correction`)
      .set('Cookie', operatorCookie)
      .send({ unitPrice: 1500 });
    expect(denied.status).toBe(403);
    const corrected = await request(server)
      .patch(`/api/jobs/${jobId}/lines/${added.body.lineId}/correction`)
      .set('Cookie', adminCookie)
      .send({ unitPrice: 1500 });
    expect(corrected.status).toBe(200);
    expect(corrected.body).toMatchObject({
      cashShop: 1500,
      cashMechanic: 0,
      bill: 1500,
    });
    const productRow = await app!
      .get<Model<Product>>(getModelToken(Product.name))
      .findById(product);
    expect(productRow?.catalogPrice).toBe(1000);
  });

  it('requires a side when a split bill changes', async () => {
    const server = app!.getHttpServer();
    const mechanicId = await createMechanic(server, adminCookie, 'Split', 3000);
    const jobId = await openJob(server, operatorCookie, 'SPL-4400');
    await setMechanic(server, operatorCookie, jobId, mechanicId);
    const paid = await pay(server, operatorCookie, jobId, {
      phone: '03005556677',
      printedName: 'Split',
      labour: 1000,
      cashShop: 600,
      cashMechanic: 400,
      clientPaymentId: 'split-1',
    });
    expect(paid.status).toBe(201);
    const missing = await request(server)
      .patch(`/api/jobs/${jobId}/labour`)
      .set('Cookie', adminCookie)
      .send({ labour: 1100 });
    expect(missing.status).toBe(409);
    expect(missing.body).toEqual({ code: 'SIDE_REQUIRED' });
    const job = await app!
      .get<Model<Job>>(getModelToken(Job.name))
      .findById(jobId);
    expect(job?.labour).toBe(1000);
    expect(job?.cashShop).toBe(600);
  });

  it('lets one of two payments win and replays the same client id', async () => {
    const server = app!.getHttpServer();
    const mechanicId = await createMechanic(server, adminCookie, 'Race', 3000);
    const jobId = await openJob(server, operatorCookie, 'RCE-9001');
    await setMechanic(server, operatorCookie, jobId, mechanicId);
    const body = {
      phone: '03008887766',
      printedName: 'Race',
      labour: 200,
      cashShop: 200,
      cashMechanic: 0,
    };
    const [one, two] = await Promise.all([
      pay(server, operatorCookie, jobId, {
        ...body,
        clientPaymentId: 'race-a',
      }),
      pay(server, operatorCookie, jobId, {
        ...body,
        clientPaymentId: 'race-b',
      }),
    ]);
    const statuses = [one.status, two.status].sort();
    expect(statuses).toEqual([201, 409]);

    const replayed = await pay(server, adminCookie, jobId, {
      ...body,
      clientPaymentId: one.status === 201 ? 'race-a' : 'race-b',
    });
    const winner = one.status === 201 ? one : two;
    expect(replayed.status).toBe(201);
    expect(replayed.body).toEqual(winner.body);
    const customers = await app!
      .get<Model<Customer>>(getModelToken(Customer.name))
      .countDocuments({ shopId, phoneCanonical: '923008887766' });
    expect(customers).toBe(1);
  });

  it('hides cost on operator history and keeps another shop separate', async () => {
    const server = app!.getHttpServer();
    const product = await createProduct(
      server,
      adminCookie,
      'Hidden cost',
      800,
    );
    await receive(server, adminCookie, product, 2, 300);
    const mechanicId = await createMechanic(server, adminCookie, 'Hide', 3000);
    const jobId = await openJob(server, operatorCookie, 'HID-2200');
    await setMechanic(server, operatorCookie, jobId, mechanicId);
    const line = await request(server)
      .post(`/api/jobs/${jobId}/lines`)
      .set('Cookie', operatorCookie)
      .send({ productId: product, qty: 1, clientLineId: 'hide-1' });
    const paid = await pay(server, operatorCookie, jobId, {
      phone: '03002223344',
      printedName: 'Hide',
      labour: 0,
      cashShop: 800,
      cashMechanic: 0,
      clientPaymentId: 'hide-1',
    });
    expect(line.status).toBe(201);
    expect(paid.status).toBe(201);
    const operatorHistory = await request(server)
      .get('/api/history')
      .query({ phone: '923002223344' })
      .set('Cookie', operatorCookie);
    expectOperatorView(operatorHistory.body);

    const otherJob = await openJob(server, otherCookie, 'OTH-2200');
    const otherPaid = await pay(server, otherCookie, otherJob, {
      phone: '03002223344',
      printedName: 'Other Hide',
      labour: 0,
      cashShop: 0,
      cashMechanic: 0,
      clientPaymentId: 'hide-other',
    });
    expect(otherPaid.status).toBe(201);
    const customers = app!.get<Model<Customer>>(getModelToken(Customer.name));
    const matches = await customers.find({ phoneCanonical: '923002223344' });
    expect(matches).toHaveLength(2);
    const ours = await request(server)
      .get('/api/history')
      .query({ phone: '03002223344' })
      .set('Cookie', adminCookie);
    expect(ours.body).toHaveLength(1);
    expect(ours.body[0].jobId).toBe(jobId);
  });

  it('refuses payment on a counted day and labour without a mechanic', async () => {
    const server = app!.getHttpServer();
    const users = app!.get<Model<User>>(getModelToken(User.name));
    const admin = await users.findOne({ email: 'amina@shop.test' });
    const drawers = app!.get<Model<DrawerCount>>(
      getModelToken(DrawerCount.name),
    );
    const open = await request(server)
      .post('/api/jobs')
      .set('Cookie', operatorCookie)
      .send({});
    const dayKey = karachiDay(new Date());
    await drawers.create({
      shopId,
      dayKey,
      openingFloat: 0,
      expected: 0,
      counted: 0,
      difference: 0,
      note: null,
      partsSales: 0,
      partsProfit: 0,
      shopShareEarned: 0,
      balancesAddedToday: 0,
      stillOnOpenCars: 0,
      countedAt: new Date(),
      userId: admin?._id,
    });
    const locked = await pay(server, operatorCookie, String(open.body.jobId), {
      phone: '03009990000',
      printedName: 'Locked',
      labour: 0,
      cashShop: 0,
      cashMechanic: 0,
      clientPaymentId: 'locked-1',
    });
    expect(locked.status).toBe(409);
    expect(locked.body).toEqual({ code: 'DAY_LOCKED' });
    await drawers.deleteOne({ shopId, dayKey });

    const bare = await openJob(server, operatorCookie, 'NOM-1');
    const missing = await pay(server, operatorCookie, bare, {
      phone: '03009991111',
      printedName: 'No mechanic',
      labour: 100,
      cashShop: 100,
      cashMechanic: 0,
      clientPaymentId: 'no-mechanic',
    });
    expect(missing.status).toBe(409);
    expect(missing.body).toEqual({ code: 'MECHANIC_REQUIRED' });
  });
});

async function openJob(
  server: Parameters<typeof request>[0],
  cookie: string,
  plate: string,
): Promise<string> {
  const opened = await request(server)
    .post('/api/jobs')
    .set('Cookie', cookie)
    .send({ plate });
  expect(opened.status).toBe(201);
  return String(opened.body.jobId);
}

async function setMechanic(
  server: Parameters<typeof request>[0],
  cookie: string,
  jobId: string,
  mechanicId: string,
): Promise<void> {
  const patched = await request(server)
    .patch(`/api/jobs/${jobId}`)
    .set('Cookie', cookie)
    .send({ mechanicId });
  expect(patched.status).toBe(200);
}

async function createMechanic(
  server: Parameters<typeof request>[0],
  cookie: string,
  name: string,
  shopShareBps: number,
): Promise<string> {
  const created = await request(server)
    .post('/api/mechanics')
    .set('Cookie', cookie)
    .send({ name, shopShareBps });
  expect(created.status).toBe(201);
  return String(created.body.id);
}

async function createProduct(
  server: Parameters<typeof request>[0],
  cookie: string,
  name: string,
  catalogPrice: number,
): Promise<string> {
  const created = await request(server)
    .post('/api/products')
    .set('Cookie', cookie)
    .send({ name, catalogPrice, unit: 'pc' });
  expect(created.status).toBe(201);
  return String(created.body.id);
}

async function receive(
  server: Parameters<typeof request>[0],
  cookie: string,
  productId: string,
  qty: number,
  unitCost: number,
): Promise<void> {
  const received = await request(server)
    .post('/api/stock-ins')
    .set('Cookie', cookie)
    .send({ productId, qty, unitCost });
  expect(received.status).toBe(201);
}

function pay(
  server: Parameters<typeof request>[0],
  cookie: string,
  jobId: string,
  body: Record<string, unknown>,
) {
  return request(server)
    .post(`/api/jobs/${jobId}/payment`)
    .set('Cookie', cookie)
    .send(body);
}

const operatorHidden = [
  'cost',
  'profit',
  'catalogPrice',
  'shopShare',
  'labourKeep',
  'shopShareBpsSnapshot',
  'outsidePaid',
  'outsideFrom',
];

function expectOperatorView(value: unknown): void {
  if (Array.isArray(value)) {
    for (const item of value) {
      expectOperatorView(item);
    }
    return;
  }
  if (typeof value === 'object' && value !== null) {
    for (const key of operatorHidden) {
      expect(Object.prototype.hasOwnProperty.call(value, key)).toBe(false);
    }
    for (const nested of Object.values(value as Record<string, unknown>)) {
      expectOperatorView(nested);
    }
  }
}

function cookieOf(raw: string | string[] | undefined): string {
  const line = Array.isArray(raw) ? raw[0] : raw;
  if (!line) {
    throw new Error('missing session cookie');
  }
  return line;
}

function sessionOf(setCookie: string): string {
  return setCookie.split(';')[0] ?? setCookie;
}
