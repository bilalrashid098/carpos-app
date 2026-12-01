/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-argument */
import { INestApplication } from '@nestjs/common';
import { getModelToken } from '@nestjs/mongoose';
import type { MongoMemoryReplSet } from 'mongodb-memory-server';
import { Model } from 'mongoose';
import request from 'supertest';
import { createApp } from '../src/create-app';
import { hashSecret } from '../src/common/passwords';
import { role } from '../src/contract';
import {
  AuditEvent,
  DrawerCount,
  Job,
  Mechanic,
  PriceChange,
  Product,
  User,
} from '../src/database';
import { startMemoryReplSet } from './support/memory-replset';

describe('jobs e2e', () => {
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

  it('resumes a plate and adds two lines', async () => {
    const server = app!.getHttpServer();
    const mats = await createProduct(server, adminCookie, 'Floor mats', 4500);
    const led = await createProduct(server, adminCookie, 'LED strip', 1800);
    await receive(server, adminCookie, mats, 10, 2800);
    await receive(server, adminCookie, led, 5, 1100);

    const opened = await request(server)
      .post('/api/jobs')
      .set('Cookie', operatorCookie)
      .send({ plate: 'LEA-1234' });
    expect(opened.status).toBe(201);
    expect(opened.body).toMatchObject({
      plateDisplay: 'LEA-1234',
      resumed: false,
    });

    const resumed = await request(server)
      .post('/api/jobs')
      .set('Cookie', adminCookie)
      .send({ plate: 'lea 1234' });
    expect(resumed.status).toBe(201);
    expect(resumed.body).toEqual({
      jobId: opened.body.jobId,
      plateDisplay: 'LEA-1234',
      resumed: true,
    });

    const first = await request(server)
      .post(`/api/jobs/${opened.body.jobId}/lines`)
      .set('Cookie', operatorCookie)
      .send({ productId: mats, qty: 1, clientLineId: 'line-mats' });
    const second = await request(server)
      .post(`/api/jobs/${opened.body.jobId}/lines`)
      .set('Cookie', operatorCookie)
      .send({ productId: led, qty: 1, clientLineId: 'line-led' });
    expect(first.status).toBe(201);
    expect(second.status).toBe(201);

    const operatorJob = await request(server)
      .get(`/api/jobs/${opened.body.jobId}`)
      .set('Cookie', operatorCookie);
    expect(operatorJob.status).toBe(200);
    expect(operatorJob.body.partsTotal).toBe(6300);
    expect(operatorJob.body.bill).toBe(6300);
    expect(operatorJob.body.lines).toHaveLength(2);
    expectOperatorView(operatorJob.body);

    const adminJob = await request(server)
      .get(`/api/jobs/${opened.body.jobId}`)
      .set('Cookie', adminCookie);
    expect(adminJob.body.lines[0].cost).toBe(2800);
    expect(adminJob.body.lines[1].cost).toBe(1100);

    const hidden = await request(server)
      .get(`/api/jobs/${opened.body.jobId}`)
      .set('Cookie', otherCookie);
    expect(hidden.status).toBe(404);
    const otherList = await request(server)
      .get('/api/jobs')
      .set('Cookie', otherCookie);
    expect(otherList.body).toEqual([]);
  });

  it('opens two walk-ins', async () => {
    const server = app!.getHttpServer();
    const first = await request(server)
      .post('/api/jobs')
      .set('Cookie', operatorCookie)
      .send({});
    const second = await request(server)
      .post('/api/jobs')
      .set('Cookie', operatorCookie)
      .send({ plate: '   ' });
    expect(first.status).toBe(201);
    expect(second.status).toBe(201);
    expect(first.body.jobId).not.toBe(second.body.jobId);
    expect(first.body.plateDisplay).toBeNull();
    expect(second.body.plateDisplay).toBeNull();
    expect(first.body.resumed).toBe(false);
    expect(second.body.resumed).toBe(false);
  });

  it('returns the same line when the client id is retried', async () => {
    const server = app!.getHttpServer();
    const bulb = await createProduct(server, adminCookie, 'Bulb', 200);
    await receive(server, adminCookie, bulb, 4, 50);
    const job = await request(server)
      .post('/api/jobs')
      .set('Cookie', operatorCookie)
      .send({});
    const added = await request(server)
      .post(`/api/jobs/${job.body.jobId}/lines`)
      .set('Cookie', operatorCookie)
      .send({ productId: bulb, qty: 1, clientLineId: 'bulb-1' });
    const retried = await request(server)
      .post(`/api/jobs/${job.body.jobId}/lines`)
      .set('Cookie', operatorCookie)
      .send({ productId: bulb, qty: 1, clientLineId: 'bulb-1' });
    expect(retried.status).toBe(201);
    expect(retried.body).toEqual(added.body);
    const stored = await app!
      .get<Model<Product>>(getModelToken(Product.name))
      .findById(bulb);
    expect(stored?.qty).toBe(3);
  });

  it('lets one of two parallel adds take the last unit', async () => {
    const server = app!.getHttpServer();
    const fuse = await createProduct(server, adminCookie, 'Fuse', 100);
    await receive(server, adminCookie, fuse, 1, 20);
    const left = await request(server)
      .post('/api/jobs')
      .set('Cookie', operatorCookie)
      .send({});
    const right = await request(server)
      .post('/api/jobs')
      .set('Cookie', operatorCookie)
      .send({});
    const [one, two] = await Promise.all([
      request(server)
        .post(`/api/jobs/${left.body.jobId}/lines`)
        .set('Cookie', operatorCookie)
        .send({ productId: fuse, qty: 1, clientLineId: 'fuse-a' }),
      request(server)
        .post(`/api/jobs/${right.body.jobId}/lines`)
        .set('Cookie', operatorCookie)
        .send({ productId: fuse, qty: 1, clientLineId: 'fuse-b' }),
    ]);
    const statuses = [one.status, two.status].sort();
    expect(statuses).toEqual([201, 409]);
    const failed = one.status === 409 ? one : two;
    expect(failed.body).toEqual({ code: 'STOCK_SHORT' });
    const stored = await app!
      .get<Model<Product>>(getModelToken(Product.name))
      .findById(fuse);
    expect(stored?.qty).toBe(0);
  });

  it('leaves the line unchanged when a quantity increase is short', async () => {
    const server = app!.getHttpServer();
    const pad = await createProduct(server, adminCookie, 'Pad', 300);
    await receive(server, adminCookie, pad, 2, 40);
    const job = await request(server)
      .post('/api/jobs')
      .set('Cookie', operatorCookie)
      .send({});
    const added = await request(server)
      .post(`/api/jobs/${job.body.jobId}/lines`)
      .set('Cookie', operatorCookie)
      .send({ productId: pad, qty: 1, clientLineId: 'pad-1' });
    const raised = await request(server)
      .patch(`/api/jobs/${job.body.jobId}/lines/${added.body.lineId}`)
      .set('Cookie', operatorCookie)
      .send({ qty: 5 });
    expect(raised.status).toBe(409);
    expect(raised.body).toEqual({ code: 'STOCK_SHORT' });
    const viewed = await request(server)
      .get(`/api/jobs/${job.body.jobId}`)
      .set('Cookie', adminCookie);
    expect(viewed.body.lines[0].qty).toBe(1);
    const stored = await app!
      .get<Model<Product>>(getModelToken(Product.name))
      .findById(pad);
    expect(stored?.qty).toBe(1);
  });

  it('blocks an operator below cost and audits the admin price', async () => {
    const server = app!.getHttpServer();
    const mats = await createProduct(server, adminCookie, 'Price mats', 4500);
    await receive(server, adminCookie, mats, 3, 2800);
    const job = await request(server)
      .post('/api/jobs')
      .set('Cookie', operatorCookie)
      .send({ plate: 'KHI-8821' });
    const added = await request(server)
      .post(`/api/jobs/${job.body.jobId}/lines`)
      .set('Cookie', operatorCookie)
      .send({ productId: mats, qty: 1, clientLineId: 'price-1' });
    const atCost = await request(server)
      .patch(`/api/jobs/${job.body.jobId}/lines/${added.body.lineId}/price`)
      .set('Cookie', operatorCookie)
      .send({ unitPrice: 2800 });
    expect(atCost.status).toBe(200);
    expect(atCost.body.unitPrice).toBe(2800);

    const denied = await request(server)
      .patch(`/api/jobs/${job.body.jobId}/lines/${added.body.lineId}/price`)
      .set('Cookie', operatorCookie)
      .send({ unitPrice: 2799 });
    expect(denied.status).toBe(403);
    expect(denied.body).toEqual({ code: 'BELOW_COST' });

    const allowed = await request(server)
      .patch(`/api/jobs/${job.body.jobId}/lines/${added.body.lineId}/price`)
      .set('Cookie', adminCookie)
      .send({ unitPrice: 2799 });
    expect(allowed.status).toBe(200);
    expect(allowed.body.unitPrice).toBe(2799);

    const audits = app!.get<Model<AuditEvent>>(getModelToken(AuditEvent.name));
    const rows = await audits.countDocuments({
      action: 'price.below_cost',
      entityId: added.body.lineId,
    });
    expect(rows).toBe(1);
    const changes = await app!
      .get<Model<PriceChange>>(getModelToken(PriceChange.name))
      .countDocuments({ lineId: added.body.lineId, belowCost: true });
    expect(changes).toBe(1);

    const product = await app!
      .get<Model<Product>>(getModelToken(Product.name))
      .findById(mats);
    expect(product?.catalogPrice).toBe(4500);
    const viewed = await request(server)
      .get(`/api/jobs/${job.body.jobId}`)
      .set('Cookie', adminCookie);
    expect(viewed.body.lines[0].unitPrice).toBe(2799);
    expect(viewed.body.lines[0].catalogPrice).toBe(4500);
    expect(viewed.body.partsTotal).toBe(2799);
  });

  it('restores quantity on delete and refuses a counted day', async () => {
    const server = app!.getHttpServer();
    const clip = await createProduct(server, adminCookie, 'Clip', 80);
    await receive(server, adminCookie, clip, 4, 15);
    const job = await request(server)
      .post('/api/jobs')
      .set('Cookie', operatorCookie)
      .send({});
    const added = await request(server)
      .post(`/api/jobs/${job.body.jobId}/lines`)
      .set('Cookie', operatorCookie)
      .send({ productId: clip, qty: 2, clientLineId: 'clip-1' });
    const viewed = await request(server)
      .get(`/api/jobs/${job.body.jobId}`)
      .set('Cookie', adminCookie);
    const dayKey = viewed.body.lines[0].dayKey as string;

    const users = app!.get<Model<User>>(getModelToken(User.name));
    const admin = await users.findOne({ email: 'amina@shop.test' });
    const drawers = app!.get<Model<DrawerCount>>(
      getModelToken(DrawerCount.name),
    );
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
    const locked = await request(server)
      .delete(`/api/jobs/${job.body.jobId}/lines/${added.body.lineId}`)
      .set('Cookie', operatorCookie);
    expect(locked.status).toBe(409);
    expect(locked.body).toEqual({ code: 'DAY_LOCKED' });
    await drawers.deleteOne({ shopId, dayKey });

    const removed = await request(server)
      .delete(`/api/jobs/${job.body.jobId}/lines/${added.body.lineId}`)
      .set('Cookie', operatorCookie);
    expect(removed.status).toBe(204);
    const stored = await app!
      .get<Model<Product>>(getModelToken(Product.name))
      .findById(clip);
    expect(stored?.qty).toBe(4);
    const after = await request(server)
      .get(`/api/jobs/${job.body.jobId}`)
      .set('Cookie', operatorCookie);
    expect(after.body.lines).toEqual([]);
  });

  it('refuses an outside line and a line on a job that is not open', async () => {
    const server = app!.getHttpServer();
    const washer = await createProduct(server, adminCookie, 'Washer', 40);
    await receive(server, adminCookie, washer, 2, 10);
    const job = await request(server)
      .post('/api/jobs')
      .set('Cookie', operatorCookie)
      .send({});
    const outside = await request(server)
      .post(`/api/jobs/${job.body.jobId}/lines`)
      .set('Cookie', operatorCookie)
      .send({
        productId: washer,
        qty: 1,
        clientLineId: 'out-1',
        kind: 'outside',
      });
    expect(outside.status).toBe(400);
    const jobs = app!.get<Model<Job>>(getModelToken(Job.name));
    await jobs.updateOne({ _id: job.body.jobId }, { status: 'paid' });
    const denied = await request(server)
      .post(`/api/jobs/${job.body.jobId}/lines`)
      .set('Cookie', operatorCookie)
      .send({ productId: washer, qty: 1, clientLineId: 'washer-1' });
    expect(denied.status).toBe(409);
    const stored = await app!
      .get<Model<Product>>(getModelToken(Product.name))
      .findById(washer);
    expect(stored?.qty).toBe(2);
  });

  it('sets the mechanic after the car is open', async () => {
    const server = app!.getHttpServer();
    const mechanic = await app!
      .get<Model<Mechanic>>(getModelToken(Mechanic.name))
      .create({
        shopId,
        name: 'Hanif',
        shopShareBps: 3000,
        active: true,
        balance: 0,
      });
    const job = await request(server)
      .post('/api/jobs')
      .set('Cookie', operatorCookie)
      .send({ plate: 'MEC-4401' });
    const patched = await request(server)
      .patch(`/api/jobs/${job.body.jobId}`)
      .set('Cookie', operatorCookie)
      .send({ mechanicId: String(mechanic._id) });
    expect(patched.status).toBe(200);
    expect(patched.body.mechanicName).toBe('Hanif');
    expect(patched.body.mechanicId).toBe(String(mechanic._id));
    expectOperatorView(patched.body);
  });

  it('sorts open cars by the last touch', async () => {
    const server = app!.getHttpServer();
    const older = await request(server)
      .post('/api/jobs')
      .set('Cookie', operatorCookie)
      .send({ plate: 'OLD-1001' });
    const newer = await request(server)
      .post('/api/jobs')
      .set('Cookie', operatorCookie)
      .send({ plate: 'NEW-2002' });
    const product = await createProduct(server, adminCookie, 'Sort part', 10);
    await receive(server, adminCookie, product, 1, 1);
    await request(server)
      .post(`/api/jobs/${older.body.jobId}/lines`)
      .set('Cookie', operatorCookie)
      .send({ productId: product, qty: 1, clientLineId: 'sort-1' });
    const list = await request(server)
      .get('/api/jobs')
      .set('Cookie', operatorCookie);
    const rows = list.body as { id: string }[];
    const ids = rows.map((row) => row.id);
    expect(ids.indexOf(older.body.jobId)).toBeLessThan(
      ids.indexOf(newer.body.jobId),
    );
  });

  it('loads a job that contains an outside line', async () => {
    const server = app!.getHttpServer();
    const mats = await createProduct(server, adminCookie, 'Outside mats', 4500);
    await receive(server, adminCookie, mats, 4, 2800);
    const opened = await request(server)
      .post('/api/jobs')
      .set('Cookie', operatorCookie)
      .send({ plate: 'OUT-3030' });
    expect(opened.status).toBe(201);

    const stock = await request(server)
      .post(`/api/jobs/${opened.body.jobId}/lines`)
      .set('Cookie', operatorCookie)
      .send({ productId: mats, qty: 1, clientLineId: 'out-read-stock' });
    expect(stock.status).toBe(201);
    const added = await request(server)
      .post(`/api/jobs/${opened.body.jobId}/outside-lines`)
      .set('Cookie', operatorCookie)
      .send({
        name: 'Android player',
        from: 'Hanif',
        paid: 8000,
        charge: 9500,
        paidBy: 'shop',
        clientLineId: 'out-read-1',
      });
    expect(added.status).toBe(201);

    const operatorJob = await request(server)
      .get(`/api/jobs/${opened.body.jobId}`)
      .set('Cookie', operatorCookie);
    expect(operatorJob.status).toBe(200);
    expect(operatorJob.body.partsTotal).toBe(14000);
    expect(operatorJob.body.bill).toBe(14000);
    const operatorLines = operatorJob.body.lines as {
      kind: string;
      name: string;
    }[];
    const operatorOutside = operatorLines.find(
      (line) => line.kind === 'outside',
    );
    const operatorStock = operatorLines.find((line) => line.kind === 'stock');
    expect(operatorStock).toMatchObject({
      kind: 'stock',
      productId: mats,
      name: 'Outside mats',
      qty: 1,
      unitPrice: 4500,
    });
    expect(operatorOutside).toEqual({
      id: added.body.id,
      kind: 'outside',
      name: 'Android player',
      qty: 1,
      outsideCharge: 9500,
      outsidePaidBy: 'shop',
      clientLineId: 'out-read-1',
      savedAt: added.body.savedAt,
      dayKey: added.body.dayKey,
    });
    expectOperatorView(operatorJob.body);
    expect(JSON.stringify(operatorJob.body)).not.toContain('Hanif');

    const adminJob = await request(server)
      .get(`/api/jobs/${opened.body.jobId}`)
      .set('Cookie', adminCookie);
    expect(adminJob.status).toBe(200);
    const adminLines = adminJob.body.lines as { kind: string }[];
    expect(adminLines.find((line) => line.kind === 'stock')).toMatchObject({
      kind: 'stock',
      cost: 2800,
      profit: 1700,
    });
    expect(adminLines.find((line) => line.kind === 'outside')).toEqual({
      id: added.body.id,
      kind: 'outside',
      name: 'Android player',
      qty: 1,
      outsideFrom: 'Hanif',
      outsidePaid: 8000,
      outsideCharge: 9500,
      outsidePaidBy: 'shop',
      profit: 1500,
      clientLineId: 'out-read-1',
      savedAt: added.body.savedAt,
      dayKey: added.body.dayKey,
    });

    const mechanic = await app!
      .get<Model<Mechanic>>(getModelToken(Mechanic.name))
      .create({
        shopId,
        name: 'Karim',
        shopShareBps: 3000,
        active: true,
        balance: 0,
      });
    const patched = await request(server)
      .patch(`/api/jobs/${opened.body.jobId}`)
      .set('Cookie', operatorCookie)
      .send({ mechanicId: String(mechanic._id) });
    expect(patched.status).toBe(200);
    expect(patched.body.mechanicName).toBe('Karim');
    const patchedLines = patched.body.lines as { kind: string }[];
    expect(patchedLines.some((line) => line.kind === 'outside')).toBe(true);
    expectOperatorView(patched.body);
    expect(JSON.stringify(patched.body)).not.toContain('Hanif');
  });
});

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

const operatorHidden = [
  'cost',
  'profit',
  'catalogPrice',
  'shopShare',
  'labourKeep',
  'shopShareBpsSnapshot',
  'paid',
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
