/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-argument */
import { readFileSync } from 'node:fs';
import { INestApplication } from '@nestjs/common';
import { getModelToken } from '@nestjs/mongoose';
import type { MongoMemoryReplSet } from 'mongodb-memory-server';
import { Model } from 'mongoose';
import request from 'supertest';
import { createApp } from '../src/create-app';
import { hashSecret } from '../src/common/passwords';
import { karachiDay } from '../src/canonical';
import { role } from '../src/contract';
import {
  BalanceLedger,
  DrawerCount,
  Job,
  JobLine,
  LabourClose,
  Mechanic,
  Product,
  Shop,
  User,
} from '../src/database';
import { rashidDayFixturePath } from '../src/money';
import { startMemoryReplSet } from './support/memory-replset';

jest.setTimeout(180_000);

type StockLine = {
  kind: 'stock';
  name: string;
  qty: number;
  unitPrice: number;
  catalogPrice?: number;
  cost: number;
};

type OutsideLine = {
  kind: 'outside';
  name: string;
  from: string;
  paid: number;
  charge: number;
  paidBy: 'shop' | 'mechanic';
};

type FixtureCar = {
  plate: string;
  labour: number;
  cashShop: number;
  cashMechanic: number;
  lines: Array<StockLine | OutsideLine>;
};

type RashidFixture = {
  mechanicName: string;
  shopShareBps: number;
  cars: FixtureCar[];
  stillOpen: { plate: string };
  figures: {
    keep: number;
    shopShare: number;
    partsSales: number;
    partsProfit: number;
    drawer: number;
    balancesAdded: number;
  };
};

type Server = Parameters<typeof request>[0];

describe('drawer e2e', () => {
  let replSet: MongoMemoryReplSet | undefined;
  let app: INestApplication | undefined;
  let superCookie = '';
  const fixture = JSON.parse(
    readFileSync(rashidDayFixturePath, 'utf8'),
  ) as RashidFixture;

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
      email: 'super-drawer@carpos.test',
      phone: null,
      passwordHash: await hashSecret('super-password'),
      pinHash: null,
      active: true,
    });
    const login = await request(app.getHttpServer())
      .post('/api/auth/admin/login')
      .send({ email: 'super-drawer@carpos.test', password: 'super-password' });
    superCookie = sessionOf(cookieOf(login.headers['set-cookie']));
  });

  afterAll(async () => {
    await app?.close();
    delete process.env.MONGO_URI;
    await replSet?.stop();
  });

  it('counts the Rashid drawer once and locks the day', async () => {
    const server = app!.getHttpServer();
    const shop = await shopWithAdmin(server, superCookie, {
      code: 'DRW70',
      email: 'amina-drawer@shop.test',
    });
    const operatorCookie = await operatorOf(
      server,
      shop.cookie,
      'DRW70',
      '1357',
    );
    const mechanicId = await createMechanic(
      server,
      shop.cookie,
      fixture.mechanicName,
      fixture.shopShareBps,
    );
    const jobs = new Map<string, string>();
    for (const car of fixture.cars) {
      jobs.set(
        car.plate,
        await payCar(server, shop.cookie, mechanicId, car, 'drw'),
      );
    }
    const openId = await openJob(server, shop.cookie, fixture.stillOpen.plate);
    await setMechanic(server, shop.cookie, openId, mechanicId);
    const openProduct = await createProduct(
      server,
      shop.cookie,
      'loose bulb',
      500,
    );
    await receive(server, shop.cookie, openProduct, 1, 100);
    const openLine = await request(server)
      .post(`/api/jobs/${openId}/lines`)
      .set('Cookie', shop.cookie)
      .send({ productId: openProduct, qty: 1, clientLineId: 'drw-open-500' });
    expect(openLine.status).toBe(201);

    const beforeLock = await request(server)
      .get('/api/drawer')
      .set('Cookie', shop.cookie);
    expect(beforeLock.status).toBe(200);
    expect(beforeLock.body).toMatchObject({
      locked: false,
      expected: fixture.figures.drawer,
    });
    expect(beforeLock.body.mechanicsStillOpen).toEqual([
      { id: mechanicId, name: fixture.mechanicName },
    ]);
    const blockedCount = await count(
      server,
      shop.cookie,
      fixture.figures.drawer,
    );
    expect(blockedCount.status).toBe(409);
    expect(blockedCount.body).toEqual({ code: 'MECHANICS_STILL_OPEN' });

    const lea = await readJob(server, shop.cookie, jobs.get('LEA-1234')!);
    const outside = lea.body.lines.find(
      (line: { kind: string }) => line.kind === 'outside',
    );
    const refused = await request(server)
      .post('/api/returns')
      .set('Cookie', shop.cookie)
      .send({ jobId: jobs.get('LEA-1234'), lineId: outside.id, qty: 1 });
    expect(refused.status).toBe(409);

    const locked = await saveClose(server, shop.cookie, mechanicId, {
      pocketAdjusted: 3300,
      lock: true,
    });
    expect(locked.status).toBe(200);
    const openDrawer = await request(server)
      .get('/api/drawer')
      .set('Cookie', shop.cookie);
    expect(openDrawer.body).toMatchObject({
      locked: false,
      expected: fixture.figures.drawer,
      mechanicsStillOpen: [],
    });
    const today = await request(server)
      .get('/api/reports/today')
      .set('Cookie', shop.cookie);
    expect(today.status).toBe(200);
    expect(today.body).toMatchObject({
      locked: false,
      partsSales: fixture.figures.partsSales,
      partsProfit: fixture.figures.partsProfit,
      shopShareEarned: fixture.figures.shopShare,
      balancesAddedToday: fixture.figures.balancesAdded,
      stillOnOpenCars: 500,
      cashInDrawer: {
        expected: fixture.figures.drawer,
        counted: null,
        difference: null,
      },
    });
    const operatorToday = await request(server)
      .get('/api/reports/today')
      .set('Cookie', operatorCookie);
    const operatorDrawer = await request(server)
      .get('/api/drawer')
      .set('Cookie', operatorCookie);
    expect(operatorToday.status).toBe(403);
    expect(operatorDrawer.status).toBe(403);

    const counted = await count(server, shop.cookie, 8600);
    expect(counted.status).toBe(201);
    expect(counted.body).toMatchObject({
      locked: true,
      count: {
        expected: fixture.figures.drawer,
        counted: 8600,
        difference: -50,
        partsSales: fixture.figures.partsSales,
        partsProfit: fixture.figures.partsProfit,
        shopShareEarned: fixture.figures.shopShare,
        balancesAddedToday: 0,
        stillOnOpenCars: 500,
      },
    });
    const again = await count(server, shop.cookie, 8600);
    expect(again.status).toBe(409);
    expect(again.body).toEqual({ code: 'COUNT_ALREADY_IN' });

    const added = await request(server)
      .post(`/api/jobs/${openId}/lines`)
      .set('Cookie', shop.cookie)
      .send({
        productId: openProduct,
        qty: 1,
        clientLineId: 'drw-after-count',
      });
    const removed = await request(server)
      .delete(`/api/jobs/${openId}/lines/${openLine.body.lineId}`)
      .set('Cookie', shop.cookie);
    const paid = await pay(server, shop.cookie, openId, {
      phone: '03001110070',
      printedName: 'Open',
      labour: 0,
      cashShop: 500,
      cashMechanic: 0,
      clientPaymentId: 'drw-open-pay',
    });
    const mats = lea.body.lines.find(
      (line: { kind: string }) => line.kind === 'stock',
    );
    const returned = await request(server)
      .post('/api/returns')
      .set('Cookie', shop.cookie)
      .send({ jobId: jobs.get('LEA-1234'), lineId: mats.id, qty: 1 });
    const reclose = await saveClose(server, shop.cookie, mechanicId, {
      pocketAdjusted: 8000,
      lock: true,
    });
    expect(added.status).toBe(409);
    expect(added.body).toEqual({ code: 'DAY_LOCKED' });
    expect(removed.status).toBe(409);
    expect(removed.body).toEqual({ code: 'DAY_LOCKED' });
    expect(paid.status).toBe(409);
    expect(paid.body).toEqual({ code: 'DAY_LOCKED' });
    expect(returned.status).toBe(409);
    expect(returned.body).toEqual({ code: 'DAY_LOCKED' });
    expect(reclose.status).toBe(409);
    expect(reclose.body).toEqual({ code: 'DAY_LOCKED' });

    const stored = await request(server)
      .get('/api/reports/today')
      .set('Cookie', shop.cookie);
    expect(stored.body).toMatchObject({
      locked: true,
      partsSales: fixture.figures.partsSales,
      cashInDrawer: {
        expected: fixture.figures.drawer,
        counted: 8600,
        difference: -50,
      },
    });
  });

  it('restores a sealed bill once on an open today and leaves yesterday stored', async () => {
    const server = app!.getHttpServer();
    const shop = await shopWithAdmin(server, superCookie, {
      code: 'LAT70',
      email: 'later-drawer@shop.test',
    });
    const operatorCookie = await operatorOf(
      server,
      shop.cookie,
      'LAT70',
      '2468',
    );
    const mechanicId = await createMechanic(
      server,
      shop.cookie,
      'Rashid',
      3000,
    );
    const productId = await createProduct(
      server,
      shop.cookie,
      'LED strip',
      1800,
    );
    await receive(server, shop.cookie, productId, 1, 1100);
    const jobId = await openJob(server, shop.cookie, 'KHI-8821');
    await setMechanic(server, shop.cookie, jobId, mechanicId);
    const stock = await request(server)
      .post(`/api/jobs/${jobId}/lines`)
      .set('Cookie', shop.cookie)
      .send({ productId, qty: 1, clientLineId: 'lat-led' });
    expect(stock.status).toBe(201);
    const outside = await request(server)
      .post(`/api/jobs/${jobId}/outside-lines`)
      .set('Cookie', shop.cookie)
      .send({
        name: 'clip',
        from: 'Hanif',
        paid: 400,
        charge: 1000,
        paidBy: 'shop',
        clientLineId: 'lat-clip',
      });
    expect(outside.status).toBe(201);
    const paid = await pay(server, shop.cookie, jobId, {
      phone: '03001110071',
      printedName: 'Later',
      labour: 1500,
      cashShop: 4300,
      cashMechanic: 0,
      clientPaymentId: 'lat-pay',
    });
    expect(paid.status).toBe(201);
    const closed = await saveClose(server, shop.cookie, mechanicId, {
      pocketAdjusted: 0,
      lock: true,
    });
    expect(closed.status).toBe(200);
    const preview = await request(server)
      .get('/api/drawer')
      .set('Cookie', shop.cookie);
    expect(preview.status).toBe(200);
    const expected = preview.body.expected as number;
    const counted = await count(server, shop.cookie, expected);
    expect(counted.status).toBe(201);

    const yesterday = previousDay(karachiDay(new Date()));
    const drawers = app!.get<Model<DrawerCount>>(
      getModelToken(DrawerCount.name),
    );
    const jobs = app!.get<Model<Job>>(getModelToken(Job.name));
    const lines = app!.get<Model<JobLine>>(getModelToken(JobLine.name));
    const closes = app!.get<Model<LabourClose>>(
      getModelToken(LabourClose.name),
    );
    const products = app!.get<Model<Product>>(getModelToken(Product.name));
    const before = await drawers.findById(counted.body.count.id as string);
    expect(before).not.toBeNull();
    await jobs.updateOne({ _id: jobId }, { $set: { dayKey: yesterday } });
    await lines.updateMany({ jobId }, { $set: { dayKey: yesterday } });
    await closes.updateOne(
      { shopId: shop.shopId, mechanicId },
      { $set: { dayKey: yesterday } },
    );
    await drawers.updateOne(
      { _id: before!._id },
      { $set: { dayKey: yesterday } },
    );
    const sealed = await drawers.findById(before!._id).lean();

    const shelfBefore = await products.findById(productId);
    expect(shelfBefore?.qty).toBe(0);
    const operatorReturn = await request(server)
      .post('/api/returns')
      .set('Cookie', operatorCookie)
      .send({ jobId, lineId: stock.body.lineId, qty: 1 });
    expect(operatorReturn.status).toBe(403);

    const returned = await request(server)
      .post('/api/returns')
      .set('Cookie', shop.cookie)
      .send({ jobId, lineId: stock.body.lineId, qty: 1 });
    expect(returned.status).toBe(201);
    expect(returned.body).toMatchObject({
      qty: 1,
      refund: 1800,
      mode: 'later',
      effectDay: karachiDay(new Date()),
    });
    const afterReturn = await products.findById(productId);
    expect(afterReturn?.qty).toBe(1);
    const midway = await request(server)
      .get('/api/drawer')
      .set('Cookie', shop.cookie);
    expect(midway.body.expected).toBe(-1800);

    const voided = await request(server)
      .post('/api/voids')
      .set('Cookie', shop.cookie)
      .send({ jobId });
    expect(voided.status).toBe(201);
    expect(voided.body).toMatchObject({
      mode: 'later',
      refund: 2500,
      partsRefund: 1000,
      profitReversed: 600,
      labourKeepClawback: 1050,
    });
    expect(String(voided.body.note)).toContain('Outside cash is not reversed.');
    const afterVoid = await products.findById(productId);
    expect(afterVoid?.qty).toBe(1);
    const job = await readJob(server, shop.cookie, jobId);
    const stockLine = job.body.lines.find(
      (line: { kind: string }) => line.kind === 'stock',
    );
    expect(stockLine.qty).toBe(1);
    expect(job.body.status).toBe('void');

    const today = await request(server)
      .get('/api/reports/today')
      .set('Cookie', shop.cookie);
    expect(today.body).toMatchObject({
      locked: false,
      partsSales: -2800,
      partsProfit: -1300,
      shopShareEarned: 0,
      balancesAddedToday: -1050,
      stillOnOpenCars: 0,
      cashInDrawer: { expected: -4300, counted: null, difference: null },
    });
    const mechanics = app!.get<Model<Mechanic>>(getModelToken(Mechanic.name));
    const mechanic = await mechanics.findById(mechanicId);
    expect(mechanic?.balance).toBe(-1050);
    const ledger = app!.get<Model<BalanceLedger>>(
      getModelToken(BalanceLedger.name),
    );
    const clawback = await ledger.findOne({
      mechanicId,
      reason: 'void_clawback',
    });
    expect(clawback?.amount).toBe(-1050);

    const after = await drawers.findById(before!._id).lean();
    expect(after).toMatchObject({
      dayKey: yesterday,
      expected: sealed?.expected,
      counted: sealed?.counted,
      difference: sealed?.difference,
      partsSales: sealed?.partsSales,
      partsProfit: sealed?.partsProfit,
      shopShareEarned: sealed?.shopShareEarned,
      balancesAddedToday: sealed?.balancesAddedToday,
      stillOnOpenCars: sealed?.stillOnOpenCars,
    });
    const second = await request(server)
      .post('/api/voids')
      .set('Cookie', shop.cookie)
      .send({ jobId });
    expect(second.status).toBe(409);
    expect(second.body).toEqual({ code: 'ALREADY_VOID' });
  });

  it('shrinks shop cash first and mechanic cash when the shop side is empty', async () => {
    const server = app!.getHttpServer();
    const held = await shopWithAdmin(server, superCookie, {
      code: 'MEK70',
      email: 'held-drawer@shop.test',
    });
    const mechanicId = await createMechanic(
      server,
      held.cookie,
      'Rashid',
      3000,
    );
    const led = await createProduct(server, held.cookie, 'LED strip', 1800);
    await receive(server, held.cookie, led, 1, 1100);
    const jobId = await openJob(server, held.cookie, 'KHI-9001');
    await setMechanic(server, held.cookie, jobId, mechanicId);
    const line = await request(server)
      .post(`/api/jobs/${jobId}/lines`)
      .set('Cookie', held.cookie)
      .send({ productId: led, qty: 1, clientLineId: 'mek-led' });
    expect(line.status).toBe(201);
    const paid = await pay(server, held.cookie, jobId, {
      phone: '03001110072',
      printedName: 'Held',
      labour: 1500,
      cashShop: 0,
      cashMechanic: 3300,
      clientPaymentId: 'mek-pay',
    });
    expect(paid.status).toBe(201);
    const closed = await saveClose(server, held.cookie, mechanicId, {
      pocketAdjusted: 3300,
      lock: true,
    });
    expect(closed.status).toBe(200);
    const tooMany = await request(server)
      .post('/api/returns')
      .set('Cookie', held.cookie)
      .send({ jobId, lineId: line.body.lineId, qty: 2 });
    expect(tooMany.status).toBe(409);
    expect(tooMany.body).toEqual({ code: 'RETURN_EXCEEDS_QTY' });
    const returned = await request(server)
      .post('/api/returns')
      .set('Cookie', held.cookie)
      .send({ jobId, lineId: line.body.lineId, qty: 1 });
    expect(returned.status).toBe(201);
    expect(returned.body).toMatchObject({ mode: 'in_place', refund: 1800 });
    const job = await readJob(server, held.cookie, jobId);
    expect(job.body.cashShop).toBe(0);
    expect(job.body.cashMechanic).toBe(1500);
    const close = await readClose(server, held.cookie, mechanicId);
    expect(close.body).toMatchObject({
      status: 'preview',
      pocketAdjusted: 3300,
    });

    const split = await shopWithAdmin(server, superCookie, {
      code: 'SPL70',
      email: 'split-drawer@shop.test',
    });
    const bulbs = await createProduct(server, split.cookie, 'bulb', 1000);
    await receive(server, split.cookie, bulbs, 5, 200);
    const splitJob = await openJob(server, split.cookie, '');
    const splitLine = await request(server)
      .post(`/api/jobs/${splitJob}/lines`)
      .set('Cookie', split.cookie)
      .send({ productId: bulbs, qty: 5, clientLineId: 'spl-bulbs' });
    expect(splitLine.status).toBe(201);
    const splitPay = await pay(server, split.cookie, splitJob, {
      phone: '03001110073',
      printedName: 'Split',
      labour: 0,
      cashShop: 2000,
      cashMechanic: 3000,
      clientPaymentId: 'spl-pay',
    });
    expect(splitPay.status).toBe(201);
    const partial = await request(server)
      .post('/api/returns')
      .set('Cookie', split.cookie)
      .send({ jobId: splitJob, lineId: splitLine.body.lineId, qty: 3 });
    expect(partial.status).toBe(201);
    const splitRead = await readJob(server, split.cookie, splitJob);
    expect(splitRead.body.cashShop).toBe(0);
    expect(splitRead.body.cashMechanic).toBe(2000);
  });

  it('lets past_due count and return, and blocks a suspended shop', async () => {
    const server = app!.getHttpServer();
    const past = await shopWithAdmin(server, superCookie, {
      code: 'PAST70',
      email: 'past-drawer@shop.test',
    });
    const productId = await createProduct(server, past.cookie, 'fuse', 100);
    await receive(server, past.cookie, productId, 1, 40);
    const jobId = await openJob(server, past.cookie, '');
    const line = await request(server)
      .post(`/api/jobs/${jobId}/lines`)
      .set('Cookie', past.cookie)
      .send({ productId, qty: 1, clientLineId: 'past-fuse' });
    expect(line.status).toBe(201);
    const paid = await pay(server, past.cookie, jobId, {
      phone: '03001110074',
      printedName: 'Past',
      labour: 0,
      cashShop: 100,
      cashMechanic: 0,
      clientPaymentId: 'past-pay',
    });
    expect(paid.status).toBe(201);
    const shops = app!.get<Model<Shop>>(getModelToken(Shop.name));
    await shops.updateOne(
      { _id: past.shopId },
      { $set: { status: 'past_due' } },
    );
    const returned = await request(server)
      .post('/api/returns')
      .set('Cookie', past.cookie)
      .send({ jobId, lineId: line.body.lineId, qty: 1 });
    expect(returned.status).toBe(201);
    const counted = await count(server, past.cookie, 0);
    expect(counted.status).toBe(201);
    expect(counted.body.count.difference).toBe(0);

    const suspended = await shopWithAdmin(server, superCookie, {
      code: 'SUSP70',
      email: 'susp-drawer@shop.test',
    });
    const fuse = await createProduct(server, suspended.cookie, 'fuse', 100);
    await receive(server, suspended.cookie, fuse, 1, 40);
    const held = await openJob(server, suspended.cookie, '');
    const heldLine = await request(server)
      .post(`/api/jobs/${held}/lines`)
      .set('Cookie', suspended.cookie)
      .send({ productId: fuse, qty: 1, clientLineId: 'susp-fuse' });
    expect(heldLine.status).toBe(201);
    const heldPay = await pay(server, suspended.cookie, held, {
      phone: '03001110075',
      printedName: 'Held',
      labour: 0,
      cashShop: 100,
      cashMechanic: 0,
      clientPaymentId: 'susp-pay',
    });
    expect(heldPay.status).toBe(201);
    const stopped = await request(server)
      .post(`/api/shops/${suspended.shopId}/suspend`)
      .set('Cookie', superCookie);
    expect(stopped.status).toBe(200);
    const refusedReturn = await request(server)
      .post('/api/returns')
      .set('Cookie', suspended.cookie)
      .send({ jobId: held, lineId: heldLine.body.lineId, qty: 1 });
    const refusedCount = await count(server, suspended.cookie, 0);
    expect(refusedReturn.status).toBe(403);
    expect(refusedReturn.body).toEqual({ code: 'SHOP_SUSPENDED' });
    expect(refusedCount.status).toBe(403);
    expect(refusedCount.body).toEqual({ code: 'SHOP_SUSPENDED' });
  });
});

function previousDay(day: string): string {
  const [year, month, date] = day.split('-').map(Number);
  const utc = new Date(Date.UTC(year ?? 0, (month ?? 1) - 1, date ?? 1));
  utc.setUTCDate(utc.getUTCDate() - 1);
  const y = utc.getUTCFullYear();
  const m = String(utc.getUTCMonth() + 1).padStart(2, '0');
  const d = String(utc.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

async function operatorOf(
  server: Server,
  adminCookie: string,
  shopCode: string,
  pin: string,
): Promise<string> {
  const created = await request(server)
    .post('/api/operators')
    .set('Cookie', adminCookie)
    .send({ name: 'Counter', pin });
  expect(created.status).toBe(201);
  const login = await request(server)
    .post('/api/auth/operator/login')
    .send({ shopCode, pin });
  expect(login.status).toBe(200);
  return sessionOf(cookieOf(login.headers['set-cookie']));
}

async function payCar(
  server: Server,
  cookie: string,
  mechanicId: string,
  car: FixtureCar,
  prefix: string,
): Promise<string> {
  const jobId = await openJob(server, cookie, car.plate);
  await setMechanic(server, cookie, jobId, mechanicId);
  for (const [index, line] of car.lines.entries()) {
    if (line.kind === 'stock') {
      const productId = await createProduct(
        server,
        cookie,
        line.name,
        line.catalogPrice ?? line.unitPrice,
      );
      await receive(server, cookie, productId, line.qty, line.cost);
      const added = await request(server)
        .post(`/api/jobs/${jobId}/lines`)
        .set('Cookie', cookie)
        .send({
          productId,
          qty: line.qty,
          clientLineId: `${prefix}-${car.plate}-${index}`,
        });
      expect(added.status).toBe(201);
      const catalog = line.catalogPrice ?? line.unitPrice;
      if (line.unitPrice !== catalog) {
        const priced = await request(server)
          .patch(`/api/jobs/${jobId}/lines/${added.body.lineId}/price`)
          .set('Cookie', cookie)
          .send({ unitPrice: line.unitPrice });
        expect(priced.status).toBe(200);
      }
    } else {
      const added = await request(server)
        .post(`/api/jobs/${jobId}/outside-lines`)
        .set('Cookie', cookie)
        .send({
          name: line.name,
          from: line.from,
          paid: line.paid,
          charge: line.charge,
          paidBy: line.paidBy,
          clientLineId: `${prefix}-${car.plate}-${index}`,
        });
      expect(added.status).toBe(201);
    }
  }
  const paid = await pay(server, cookie, jobId, {
    phone: '03001110001',
    printedName: car.plate,
    labour: car.labour,
    cashShop: car.cashShop,
    cashMechanic: car.cashMechanic,
    clientPaymentId: `${prefix}-${car.plate}`,
  });
  expect(paid.status).toBe(201);
  return jobId;
}

function count(server: Server, cookie: string, counted: number) {
  return request(server)
    .post('/api/drawer')
    .set('Cookie', cookie)
    .send({ counted, confirm: true });
}

function readClose(server: Server, cookie: string, mechanicId: string) {
  return request(server).get(`/api/closes/${mechanicId}`).set('Cookie', cookie);
}

function saveClose(
  server: Server,
  cookie: string,
  mechanicId: string,
  body: Record<string, unknown>,
) {
  return request(server)
    .put(`/api/closes/${mechanicId}`)
    .set('Cookie', cookie)
    .send(body);
}

function readJob(server: Server, cookie: string, jobId: string) {
  return request(server).get(`/api/jobs/${jobId}`).set('Cookie', cookie);
}

async function openJob(
  server: Server,
  cookie: string,
  plate: string,
): Promise<string> {
  const opened = await request(server)
    .post('/api/jobs')
    .set('Cookie', cookie)
    .send(plate ? { plate } : {});
  expect(opened.status).toBe(201);
  return String(opened.body.jobId);
}

async function setMechanic(
  server: Server,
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
  server: Server,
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
  server: Server,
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
  server: Server,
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
  server: Server,
  cookie: string,
  jobId: string,
  body: Record<string, unknown>,
) {
  return request(server)
    .post(`/api/jobs/${jobId}/payment`)
    .set('Cookie', cookie)
    .send(body);
}

async function shopWithAdmin(
  server: Server,
  superCookie: string,
  input: { code: string; email: string },
): Promise<{ shopId: string; cookie: string }> {
  const shop = await request(server)
    .post('/api/shops')
    .set('Cookie', superCookie)
    .send({ name: input.code, city: 'Karachi', code: input.code });
  expect(shop.status).toBe(201);
  const admin = await request(server)
    .post(`/api/shops/${shop.body.id}/admins`)
    .set('Cookie', superCookie)
    .send({
      name: 'Admin',
      email: input.email,
      password: 'admin-password',
    });
  expect(admin.status).toBe(201);
  const login = await request(server)
    .post('/api/auth/admin/login')
    .send({ email: input.email, password: 'admin-password' });
  expect(login.status).toBe(200);
  return {
    shopId: String(shop.body.id),
    cookie: sessionOf(cookieOf(login.headers['set-cookie'])),
  };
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
