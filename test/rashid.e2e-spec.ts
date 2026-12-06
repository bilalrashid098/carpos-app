/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-argument */
import { readFileSync } from 'node:fs';
import { INestApplication } from '@nestjs/common';
import { getModelToken } from '@nestjs/mongoose';
import type { MongoMemoryReplSet } from 'mongodb-memory-server';
import { Model } from 'mongoose';
import request from 'supertest';
import { createApp } from '../src/create-app';
import { hashSecret } from '../src/common/passwords';
import { role } from '../src/contract';
import { DrawerCount, Job, JobLine, LabourClose, User } from '../src/database';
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
  profit: number;
};

type OutsideLine = {
  kind: 'outside';
  name: string;
  from: string;
  paid: number;
  charge: number;
  paidBy: 'shop' | 'mechanic';
  profit: number;
};

type FixtureCar = {
  plate: string;
  labour: number;
  parts: number;
  bill: number;
  cashShop: number;
  cashMechanic: number;
  lines: Array<StockLine | OutsideLine>;
};

type RashidFixture = {
  mechanicName: string;
  shopShareBps: number;
  openingFloat: number;
  cars: FixtureCar[];
  stillOpen: { plate: string };
  figures: {
    bills: number;
    labour: number;
    keep: number;
    shopShare: number;
    partsSales: number;
    partsProfit: number;
    pocket: number;
    sentence: string;
    hanif: number;
    drawer: number;
    balancesAdded: number;
  };
};

type Server = Parameters<typeof request>[0];

type SoldDay = {
  mechanicId: string;
  leaId: string;
  khiId: string;
  openId: string;
  matsLineId: string;
  matsProductId: string;
};

const fixture = JSON.parse(
  readFileSync(rashidDayFixturePath, 'utf8'),
) as RashidFixture;

const openPart = { name: 'bulb', catalogPrice: 500, cost: 100 };

describe('Rashid day over HTTP', () => {
  let replSet: MongoMemoryReplSet | undefined;
  let app: INestApplication | undefined;
  let superCookie = '';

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
      email: 'super-rashid@carpos.test',
      phone: null,
      passwordHash: await hashSecret('super-password'),
      pinHash: null,
      active: true,
    });
    const login = await request(app.getHttpServer())
      .post('/api/auth/admin/login')
      .send({ email: 'super-rashid@carpos.test', password: 'super-password' });
    superCookie = sessionOf(cookieOf(login.headers['set-cookie']));
  });

  afterAll(async () => {
    await app?.close();
    delete process.env.MONGO_URI;
    await replSet?.stop();
  });

  it('sells the worked day, counts 8600, and keeps yesterday stored', async () => {
    const server = app!.getHttpServer();
    const shop = await shopWithAdmin(server, superCookie, {
      code: 'RSH82',
      email: 'rashid-day@shop.test',
    });
    const sold = await sellDay(server, shop.cookie, {
      prefix: 'rsh',
      paidBy: 'shop',
      phones: ['03008210001', '03008210002'],
    });

    const close = await readClose(server, shop.cookie, sold.mechanicId);
    expect(close.status).toBe(200);
    expect(close.body).toMatchObject({
      status: 'preview',
      labourTotal: fixture.figures.labour,
      labourKeep: fixture.figures.keep,
      shopShare: fixture.figures.shopShare,
      outsideHePaid: 0,
      takeHome: fixture.figures.keep,
      pocketPrefilled: fixture.figures.pocket,
      pocketAdjusted: null,
      sentence: fixture.figures.sentence,
      priorBalance: fixture.figures.balancesAdded,
    });
    expect(close.body.jobIds).toEqual([sold.leaId, sold.khiId]);
    expect(close.body.openCars).toEqual([
      expect.objectContaining({
        id: sold.openId,
        plateDisplay: fixture.stillOpen.plate,
        partsTotal: openPart.catalogPrice,
      }),
    ]);

    const lea = await readJob(server, shop.cookie, sold.leaId);
    const khi = await readJob(server, shop.cookie, sold.khiId);
    const open = await readJob(server, shop.cookie, sold.openId);
    expect(lea.body.bill + khi.body.bill).toBe(fixture.figures.bills);
    expect(lea.body.labour + khi.body.labour).toBe(fixture.figures.labour);
    expect(lea.body).toMatchObject({
      status: 'paid',
      cashShop: fixture.cars[0]?.cashShop,
      cashMechanic: fixture.cars[0]?.cashMechanic,
      bill: fixture.cars[0]?.bill,
    });
    expect(khi.body).toMatchObject({
      status: 'paid',
      cashShop: fixture.cars[1]?.cashShop,
      cashMechanic: fixture.cars[1]?.cashMechanic,
      bill: fixture.cars[1]?.bill,
    });
    const mats = lineNamed(lea.body.lines, 'stock', 'floor mats');
    const player = lineNamed(lea.body.lines, 'outside', 'Android player');
    const led = lineNamed(khi.body.lines, 'stock', 'LED strip');
    expect(mats).toMatchObject({
      id: sold.matsLineId,
      unitPrice: 4000,
      catalogPrice: 4500,
      cost: 2800,
      profit: 1200,
    });
    expect(player).toMatchObject({
      outsideFrom: 'Hanif',
      outsidePaid: fixture.figures.hanif,
      outsideCharge: 9500,
      outsidePaidBy: 'shop',
      profit: 1500,
    });
    expect(led).toMatchObject({
      unitPrice: 1800,
      cost: 1100,
      profit: 700,
    });
    expect(open.body).toMatchObject({
      status: 'open',
      partsTotal: openPart.catalogPrice,
      bill: openPart.catalogPrice,
      labour: 0,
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
      stillOnOpenCars: openPart.catalogPrice,
      cashInDrawer: {
        expected: fixture.figures.drawer,
        counted: null,
        difference: null,
      },
    });
    const drawer = await request(server)
      .get('/api/drawer')
      .set('Cookie', shop.cookie);
    expect(drawer.status).toBe(200);
    expect(drawer.body).toMatchObject({
      locked: false,
      expected: fixture.figures.drawer,
      mechanicsStillOpen: [{ id: sold.mechanicId, name: fixture.mechanicName }],
    });

    const locked = await saveClose(server, shop.cookie, sold.mechanicId, {
      pocketAdjusted: fixture.figures.pocket,
      lock: true,
    });
    expect(locked.status).toBe(200);
    expect(locked.body).toMatchObject({
      status: 'locked',
      pocketAdjusted: fixture.figures.pocket,
      sentence: fixture.figures.sentence,
      labourKeep: fixture.figures.keep,
      shopShare: fixture.figures.shopShare,
    });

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
        balancesAddedToday: fixture.figures.balancesAdded,
        stillOnOpenCars: openPart.catalogPrice,
      },
    });

    const refused = await request(server)
      .post('/api/returns')
      .set('Cookie', shop.cookie)
      .send({ jobId: sold.leaId, lineId: sold.matsLineId, qty: 1 });
    expect(refused.status).toBe(409);
    expect(refused.body).toEqual({ code: 'DAY_LOCKED' });

    const todayKey = String(drawer.body.dayKey);
    const yesterday = previousDay(todayKey);
    const countId = String(counted.body.count.id);
    await sealAsYesterday(app!, {
      shopId: shop.shopId,
      mechanicId: sold.mechanicId,
      jobIds: [sold.leaId, sold.khiId],
      countId,
      yesterday,
    });

    const drawers = app!.get<Model<DrawerCount>>(
      getModelToken(DrawerCount.name),
    );
    const sealed = await drawers.findById(countId).lean();
    expect(sealed).toMatchObject({
      dayKey: yesterday,
      expected: fixture.figures.drawer,
      counted: 8600,
      difference: -50,
      partsSales: fixture.figures.partsSales,
      partsProfit: fixture.figures.partsProfit,
      shopShareEarned: fixture.figures.shopShare,
      balancesAddedToday: fixture.figures.balancesAdded,
      stillOnOpenCars: openPart.catalogPrice,
    });

    const shelfBefore = await request(server)
      .get('/api/products')
      .set('Cookie', shop.cookie);
    expect(productQty(shelfBefore.body, sold.matsProductId)).toBe(0);

    const returned = await request(server)
      .post('/api/returns')
      .set('Cookie', shop.cookie)
      .send({ jobId: sold.leaId, lineId: sold.matsLineId, qty: 1 });
    expect(returned.status).toBe(201);
    expect(returned.body).toMatchObject({
      mode: 'later',
      refund: 4000,
      effectDay: todayKey,
    });

    const shelfAfter = await request(server)
      .get('/api/products')
      .set('Cookie', shop.cookie);
    expect(productQty(shelfAfter.body, sold.matsProductId)).toBe(1);
    const openToday = await request(server)
      .get('/api/reports/today')
      .set('Cookie', shop.cookie);
    expect(openToday.body.locked).toBe(false);
    expect(openToday.body.cashInDrawer.counted).toBeNull();

    const after = await drawers.findById(countId).lean();
    expect(after).toEqual(sealed);
  });

  it('keeps the drawer at 8650 when Rashid paid Hanif', async () => {
    const server = app!.getHttpServer();
    const shop = await shopWithAdmin(server, superCookie, {
      code: 'HEP82',
      email: 'hepaid-rashid@shop.test',
    });
    const sold = await sellDay(server, shop.cookie, {
      prefix: 'hep',
      paidBy: 'mechanic',
      phones: ['03008220001', '03008220002'],
    });

    const lea = await readJob(server, shop.cookie, sold.leaId);
    const player = lineNamed(lea.body.lines, 'outside', 'Android player');
    expect(player).toMatchObject({
      outsideFrom: 'Hanif',
      outsidePaid: fixture.figures.hanif,
      outsidePaidBy: 'mechanic',
    });
    expect(lea.body.bill).toBe(fixture.cars[0]?.bill);

    const close = await readClose(server, shop.cookie, sold.mechanicId);
    expect(close.status).toBe(200);
    expect(close.body).toMatchObject({
      labourTotal: fixture.figures.labour,
      labourKeep: fixture.figures.keep,
      outsideHePaid: fixture.figures.hanif,
      takeHome: fixture.figures.keep + fixture.figures.hanif,
      pocketPrefilled: fixture.figures.pocket,
    });

    const drawer = await request(server)
      .get('/api/drawer')
      .set('Cookie', shop.cookie);
    expect(drawer.status).toBe(200);
    expect(drawer.body).toMatchObject({
      locked: false,
      expected: fixture.figures.drawer,
    });
    const today = await request(server)
      .get('/api/reports/today')
      .set('Cookie', shop.cookie);
    expect(today.body).toMatchObject({
      partsSales: fixture.figures.partsSales,
      partsProfit: fixture.figures.partsProfit,
      stillOnOpenCars: openPart.catalogPrice,
      cashInDrawer: { expected: fixture.figures.drawer },
    });
  });
});

async function sellDay(
  server: Server,
  cookie: string,
  input: { prefix: string; paidBy: 'shop' | 'mechanic'; phones: string[] },
): Promise<SoldDay> {
  const settings = await request(server)
    .patch('/api/settings')
    .set('Cookie', cookie)
    .send({ openingFloat: fixture.openingFloat });
  expect(settings.status).toBe(200);
  expect(settings.body.openingFloat).toBe(fixture.openingFloat);

  const mechanicId = await createMechanic(
    server,
    cookie,
    fixture.mechanicName,
    fixture.shopShareBps,
  );
  const ids = new Map<string, string>();
  let matsLineId = '';
  let matsProductId = '';
  for (const [carIndex, car] of fixture.cars.entries()) {
    const jobId = await openJob(server, cookie, car.plate);
    await setMechanic(server, cookie, jobId, mechanicId);
    for (const [index, line] of car.lines.entries()) {
      const clientLineId = `${input.prefix}-${car.plate}-${index}`;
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
          .send({ productId, qty: line.qty, clientLineId });
        expect(added.status).toBe(201);
        if (line.name === 'floor mats') {
          matsLineId = String(added.body.lineId);
          matsProductId = productId;
        }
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
            paidBy: input.paidBy,
            clientLineId,
          });
        expect(added.status).toBe(201);
      }
    }
    const paid = await pay(server, cookie, jobId, {
      phone: input.phones[carIndex],
      printedName: car.plate,
      labour: car.labour,
      cashShop: car.cashShop,
      cashMechanic: car.cashMechanic,
      clientPaymentId: `${input.prefix}-${car.plate}`,
    });
    expect(paid.status).toBe(201);
    ids.set(car.plate, jobId);
  }

  const openId = await openJob(server, cookie, fixture.stillOpen.plate);
  await setMechanic(server, cookie, openId, mechanicId);
  const bulbId = await createProduct(
    server,
    cookie,
    openPart.name,
    openPart.catalogPrice,
  );
  await receive(server, cookie, bulbId, 1, openPart.cost);
  const openLine = await request(server)
    .post(`/api/jobs/${openId}/lines`)
    .set('Cookie', cookie)
    .send({
      productId: bulbId,
      qty: 1,
      clientLineId: `${input.prefix}-open-500`,
    });
  expect(openLine.status).toBe(201);

  return {
    mechanicId,
    leaId: requiredId(ids, 'LEA-1234'),
    khiId: requiredId(ids, 'KHI-8821'),
    openId,
    matsLineId,
    matsProductId,
  };
}

/**
 * The API sells and counts "today" only. Shift the sealed Rashid day back one
 * Karachi day so the next return is a later return against a stored count.
 */
async function sealAsYesterday(
  app: INestApplication,
  input: {
    shopId: string;
    mechanicId: string;
    jobIds: string[];
    countId: string;
    yesterday: string;
  },
): Promise<void> {
  const jobs = app.get<Model<Job>>(getModelToken(Job.name));
  const lines = app.get<Model<JobLine>>(getModelToken(JobLine.name));
  const closes = app.get<Model<LabourClose>>(getModelToken(LabourClose.name));
  const drawers = app.get<Model<DrawerCount>>(getModelToken(DrawerCount.name));
  const movedJobs = await jobs.updateMany(
    { _id: { $in: input.jobIds } },
    { $set: { dayKey: input.yesterday } },
  );
  const movedLines = await lines.updateMany(
    { jobId: { $in: input.jobIds } },
    { $set: { dayKey: input.yesterday } },
  );
  const movedClose = await closes.updateOne(
    { shopId: input.shopId, mechanicId: input.mechanicId },
    { $set: { dayKey: input.yesterday } },
  );
  const movedCount = await drawers.updateOne(
    { _id: input.countId },
    { $set: { dayKey: input.yesterday } },
  );
  expect(movedJobs.modifiedCount).toBe(input.jobIds.length);
  expect(movedLines.modifiedCount).toBe(3);
  expect(movedClose.modifiedCount).toBe(1);
  expect(movedCount.modifiedCount).toBe(1);
}

function lineNamed(
  lines: Array<{ kind: string; name: string }>,
  kind: string,
  name: string,
): { kind: string; name: string } {
  const found = lines.find((line) => line.kind === kind && line.name === name);
  expect(found).toBeDefined();
  return found!;
}

function productQty(
  products: Array<{ id: string; qty: number }>,
  productId: string,
): number {
  const found = products.find((product) => product.id === productId);
  expect(found).toBeDefined();
  return found!.qty;
}

function requiredId(ids: Map<string, string>, plate: string): string {
  const id = ids.get(plate);
  if (!id) {
    throw new Error(`missing ${plate}`);
  }
  return id;
}

function previousDay(day: string): string {
  const [year, month, date] = day.split('-').map(Number);
  const utc = new Date(Date.UTC(year ?? 0, (month ?? 1) - 1, date ?? 1));
  utc.setUTCDate(utc.getUTCDate() - 1);
  const y = utc.getUTCFullYear();
  const m = String(utc.getUTCMonth() + 1).padStart(2, '0');
  const d = String(utc.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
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
    .send({ plate });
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
