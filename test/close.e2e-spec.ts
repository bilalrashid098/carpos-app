/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-argument */
import { readFileSync } from 'node:fs';
import { INestApplication } from '@nestjs/common';
import { getModelToken } from '@nestjs/mongoose';
import type { MongoMemoryReplSet } from 'mongodb-memory-server';
import { Model, Types } from 'mongoose';
import request from 'supertest';
import { createApp } from '../src/create-app';
import { hashSecret } from '../src/common/passwords';
import { AppError } from '../src/common/app-error';
import { karachiDay } from '../src/canonical';
import { role } from '../src/contract';
import { DrawerCount, Mechanic, Shop, User } from '../src/database';
import { ClosesService } from '../src/closes';
import { expectedDrawer, handshake, rashidDayFixturePath } from '../src/money';
import { startMemoryReplSet } from './support/memory-replset';

jest.setTimeout(120_000);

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
  openingFloat: number;
  outsideShopPaid: number;
  laterReturnRefunds: number;
  lockedVoidRefunds: number;
  cars: FixtureCar[];
  stillOpen: { plate: string };
  figures: {
    bills: number;
    labour: number;
    keep: number;
    shopShare: number;
    pocket: number;
    sentence: string;
    drawer: number;
  };
};

const pockets = [
  {
    pocket: 3300,
    sentence: 'Rashid gives you Rs 150',
    direction: 'gives',
    amount: 150,
  },
  {
    pocket: 8000,
    sentence: 'Rashid gives you Rs 4,850',
    direction: 'gives',
    amount: 4850,
  },
  {
    pocket: 0,
    sentence: 'Pay Rashid Rs 3,150',
    direction: 'pay',
    amount: 3150,
  },
] as const;

describe('labour close e2e', () => {
  let replSet: MongoMemoryReplSet | undefined;
  let app: INestApplication | undefined;
  let superCookie = '';
  let adminCookie = '';
  let operatorCookie = '';
  let shopId = '';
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
      email: 'super-close@carpos.test',
      phone: null,
      passwordHash: await hashSecret('super-password'),
      pinHash: null,
      active: true,
    });
    const server = app.getHttpServer();
    const superLogin = await request(server)
      .post('/api/auth/admin/login')
      .send({ email: 'super-close@carpos.test', password: 'super-password' });
    superCookie = sessionOf(cookieOf(superLogin.headers['set-cookie']));

    const shop = await shopWithAdmin(server, superCookie, {
      code: 'CLOS60',
      email: 'amina-close@shop.test',
    });
    shopId = shop.shopId;
    adminCookie = shop.cookie;
    await request(server)
      .post('/api/operators')
      .set('Cookie', adminCookie)
      .send({ name: 'Counter', pin: '2468' });
    const operatorLogin = await request(server)
      .post('/api/auth/operator/login')
      .send({ shopCode: 'CLOS60', pin: '2468' });
    operatorCookie = sessionOf(cookieOf(operatorLogin.headers['set-cookie']));
  });

  afterAll(async () => {
    await app?.close();
    delete process.env.MONGO_URI;
    await replSet?.stop();
  });

  it('runs the three Rashid pockets, then lock and reopen', async () => {
    const server = app!.getHttpServer();
    const day = karachiDay(new Date());
    const mechanicId = await createMechanic(
      server,
      adminCookie,
      fixture.mechanicName,
      fixture.shopShareBps,
    );
    const mechanics = app!.get<Model<Mechanic>>(getModelToken(Mechanic.name));
    await mechanics.updateOne({ _id: mechanicId }, { $set: { balance: 500 } });

    const jobs = new Map<string, string>();
    for (const car of fixture.cars) {
      jobs.set(car.plate, await payCar(server, adminCookie, mechanicId, car));
    }
    const openId = await openJob(server, adminCookie, fixture.stillOpen.plate);
    await setMechanic(server, adminCookie, openId, mechanicId);
    const walkIn = await openJob(server, adminCookie, '');
    const walked = await pay(server, adminCookie, walkIn, {
      phone: '03001110099',
      printedName: 'Walk in',
      labour: 0,
      cashShop: 0,
      cashMechanic: 0,
      clientPaymentId: 'close-walk-in',
    });
    expect(walked.status).toBe(201);

    const standing = await request(server)
      .patch(`/api/mechanics/${mechanicId}`)
      .set('Cookie', adminCookie)
      .send({ shopShareBps: 1000 });
    expect(standing.status).toBe(200);
    expect(standing.body.shopShareBps).toBe(1000);

    const preview = await readClose(server, adminCookie, mechanicId);
    expect(preview.status).toBe(200);
    expect(preview.body).toMatchObject({
      id: null,
      mechanicName: fixture.mechanicName,
      status: 'preview',
      percentMode: 'snapshots',
      overrideBps: null,
      labourTotal: fixture.figures.labour,
      labourKeep: fixture.figures.keep,
      shopShare: fixture.figures.shopShare,
      outsideHePaid: 0,
      takeHome: fixture.figures.keep,
      pocketPrefilled: fixture.figures.pocket,
      pocketAdjusted: null,
      pocketDifference: 0,
      sentence: fixture.figures.sentence,
      previousSentences: [],
      priorBalance: 500,
      shopCash: shopCashOf(fixture),
    });
    expect(preview.body.openCars).toEqual([
      expect.objectContaining({
        id: openId,
        plateDisplay: fixture.stillOpen.plate,
        partsTotal: 0,
      }),
    ]);
    expect(preview.body.jobIds).toHaveLength(fixture.cars.length);
    expect(preview.body.jobIds).not.toContain(openId);
    expect(preview.body.jobIds).not.toContain(walkIn);
    await expectMarks(server, adminCookie, jobs);

    for (const item of pockets) {
      const saved = await saveClose(server, adminCookie, mechanicId, {
        pocketAdjusted: item.pocket,
        lock: false,
        shopId: '000000000000000000000099',
      });
      expect(saved.status).toBe(200);
      expect(saved.body.sentence).toBe(item.sentence);
      expect(saved.body.sentence).toBe(
        handshake(fixture.mechanicName, fixture.figures.keep, item.pocket)
          .sentence,
      );
      expect(saved.body).toMatchObject({
        status: 'preview',
        direction: item.direction,
        amount: item.amount,
        pocketAdjusted: item.pocket,
        pocketPrefilled: fixture.figures.pocket,
        pocketDifference: item.pocket - fixture.figures.pocket,
        takeHome: fixture.figures.keep,
        labourKeep: fixture.figures.keep,
        priorBalance: 500,
      });
      expect(saved.body.jobIds).not.toContain(openId);
      expect(
        expectedDrawer({
          openingFloat: fixture.openingFloat,
          bills: fixture.figures.bills,
          outsideShopPaid: fixture.outsideShopPaid,
          mechanicTakeHome: saved.body.takeHome,
          laterReturnRefunds: fixture.laterReturnRefunds,
          lockedVoidRefunds: fixture.lockedVoidRefunds,
        }),
      ).toBe(fixture.figures.drawer);
      await expectMarks(server, adminCookie, jobs);
      for (const car of fixture.cars) {
        const job = await readJob(server, adminCookie, jobs.get(car.plate)!);
        expect(job.body.closeId).toBeNull();
      }
    }

    const overridden = await saveClose(server, adminCookie, mechanicId, {
      pocketAdjusted: fixture.figures.pocket,
      overrideBps: 0,
      lock: false,
    });
    expect(overridden.status).toBe(200);
    expect(overridden.body).toMatchObject({
      percentMode: 'override',
      overrideBps: 0,
      labourKeep: fixture.figures.labour,
      takeHome: fixture.figures.labour,
      sentence: 'Pay Rashid Rs 1,200',
    });
    await expectMarks(server, adminCookie, jobs);

    const cleared = await saveClose(server, adminCookie, mechanicId, {
      pocketAdjusted: fixture.figures.pocket,
      overrideBps: null,
      lock: false,
    });
    expect(cleared.body).toMatchObject({
      percentMode: 'snapshots',
      overrideBps: null,
      labourKeep: fixture.figures.keep,
      sentence: fixture.figures.sentence,
    });

    const closes = app!.get(ClosesService, { strict: false });
    await expectOpen(closes, shopId, day);

    const locked = await saveClose(server, adminCookie, mechanicId, {
      pocketAdjusted: 8000,
      lock: true,
    });
    expect(locked.status).toBe(200);
    expect(locked.body).toMatchObject({
      status: 'locked',
      sentence: 'Rashid gives you Rs 4,850',
      pocketAdjusted: 8000,
      priorBalance: 500,
      labourKeep: fixture.figures.keep,
    });
    expect(locked.body.jobIds).toEqual(
      fixture.cars.map((car) => jobs.get(car.plate)),
    );
    for (const car of fixture.cars) {
      const job = await readJob(server, adminCookie, jobs.get(car.plate)!);
      expect(job.body.closeId).toBe(locked.body.id);
      expect(job.body.cashShop).toBe(car.cashShop);
      expect(job.body.cashMechanic).toBe(car.cashMechanic);
    }
    const balance = await request(server)
      .get(`/api/mechanics/${mechanicId}`)
      .set('Cookie', adminCookie);
    expect(balance.body.balance).toBe(500);

    const listed = await request(server)
      .get('/api/closes')
      .set('Cookie', adminCookie);
    expect(listed.status).toBe(200);
    expect(listed.body).toEqual([
      {
        mechanicId,
        mechanicName: fixture.mechanicName,
        status: 'locked',
        sentence: 'Rashid gives you Rs 4,850',
      },
    ]);

    const again = await saveClose(server, adminCookie, mechanicId, {
      pocketAdjusted: 3300,
      lock: true,
    });
    expect(again.status).toBe(409);
    expect(again.body).toEqual({ code: 'CLOSE_LOCKED' });
    await expect(
      closes.assertAllPaidMechanicsLocked(shopId, day),
    ).resolves.toBeUndefined();

    const otherId = await createMechanic(server, adminCookie, 'Sami', 3000);
    const otherJob = await openJob(server, adminCookie, 'SAM-1');
    await setMechanic(server, adminCookie, otherJob, otherId);
    const otherPaid = await pay(server, adminCookie, otherJob, {
      phone: '03001110077',
      printedName: 'Sami car',
      labour: 0,
      cashShop: 0,
      cashMechanic: 0,
      clientPaymentId: 'close-sami',
    });
    expect(otherPaid.status).toBe(201);
    await expectOpen(closes, shopId, day);

    const sami = await saveClose(server, adminCookie, otherId, {
      pocketAdjusted: 0,
      lock: true,
    });
    expect(sami.status).toBe(200);
    expect(sami.body.sentence).toBe('Even. No cash changes hands.');
    await expect(
      closes.assertAllPaidMechanicsLocked(shopId, day),
    ).resolves.toBeUndefined();

    const khi = fixture.cars[1];
    const corrected = await request(server)
      .patch(`/api/jobs/${jobs.get(khi.plate)}/labour`)
      .set('Cookie', adminCookie)
      .send({ labour: khi.labour });
    expect(corrected.status).toBe(200);
    const reopened = await readClose(server, adminCookie, mechanicId);
    expect(reopened.body).toMatchObject({
      status: 'preview',
      pocketAdjusted: 8000,
      sentence: 'Rashid gives you Rs 4,850',
      previousSentences: ['Rashid gives you Rs 4,850'],
      priorBalance: 500,
    });
    await expectMarks(server, adminCookie, jobs);
    await expectOpen(closes, shopId, day);

    const kept = await saveClose(server, adminCookie, mechanicId, {
      pocketAdjusted: 8000,
      lock: false,
    });
    expect(kept.body.pocketAdjusted).toBe(8000);
    expect(kept.body.status).toBe('preview');
    for (const car of fixture.cars) {
      const job = await readJob(server, adminCookie, jobs.get(car.plate)!);
      expect(job.body.closeId).toBeNull();
    }

    const relocked = await saveClose(server, adminCookie, mechanicId, {
      pocketAdjusted: 8000,
      lock: true,
    });
    expect(relocked.body.status).toBe('locked');
    expect(relocked.body.previousSentences).toEqual([
      'Rashid gives you Rs 4,850',
    ]);
    await expect(
      closes.assertAllPaidMechanicsLocked(shopId, day),
    ).resolves.toBeUndefined();

    const drawers = app!.get<Model<DrawerCount>>(
      getModelToken(DrawerCount.name),
    );
    await drawers.create({
      shopId,
      dayKey: day,
      openingFloat: 0,
      expected: fixture.figures.drawer,
      counted: fixture.figures.drawer,
      difference: 0,
      note: null,
      partsSales: 0,
      partsProfit: 0,
      shopShareEarned: 0,
      balancesAddedToday: 0,
      stillOnOpenCars: 0,
      countedAt: new Date(),
      userId: new Types.ObjectId(),
    });
    const blocked = await saveClose(server, adminCookie, mechanicId, {
      pocketAdjusted: 8000,
      lock: true,
    });
    expect(blocked.status).toBe(409);
    expect(blocked.body).toEqual({ code: 'DAY_LOCKED' });
    await expect(
      closes.reopenIfLocked(jobs.get(khi.plate)!),
    ).rejects.toMatchObject({
      code: 'DAY_LOCKED',
    });
  });

  it('hides the close from an operator', async () => {
    const server = app!.getHttpServer();
    const listed = await request(server)
      .get('/api/closes')
      .set('Cookie', operatorCookie);
    const saved = await request(server)
      .put('/api/closes/000000000000000000000001')
      .set('Cookie', operatorCookie)
      .send({ pocketAdjusted: 0, lock: true });
    expect(listed.status).toBe(403);
    expect(saved.status).toBe(403);
  });

  it('lets past_due lock and refuses a suspended shop', async () => {
    const server = app!.getHttpServer();
    const past = await shopWithAdmin(server, superCookie, {
      code: 'PAST60',
      email: 'past-close@shop.test',
    });
    const pastMechanic = await createMechanic(
      server,
      past.cookie,
      'Past',
      3000,
    );
    const shops = app!.get<Model<Shop>>(getModelToken(Shop.name));
    await shops.updateOne(
      { _id: past.shopId },
      { $set: { status: 'past_due' } },
    );
    const pastLock = await saveClose(server, past.cookie, pastMechanic, {
      pocketAdjusted: 0,
      lock: true,
    });
    expect(pastLock.status).toBe(200);
    expect(pastLock.body.status).toBe('locked');
    expect(pastLock.body.sentence).toBe('Even. No cash changes hands.');

    const suspended = await shopWithAdmin(server, superCookie, {
      code: 'SUSP60',
      email: 'susp-close@shop.test',
    });
    const suspendedMechanic = await createMechanic(
      server,
      suspended.cookie,
      'Held',
      3000,
    );
    const stopped = await request(server)
      .post(`/api/shops/${suspended.shopId}/suspend`)
      .set('Cookie', superCookie);
    expect(stopped.status).toBe(200);
    const refused = await saveClose(
      server,
      suspended.cookie,
      suspendedMechanic,
      { pocketAdjusted: 0, lock: true },
    );
    expect(refused.status).toBe(403);
    expect(refused.body).toEqual({ code: 'SHOP_SUSPENDED' });
  });
});

function shopCashOf(day: RashidFixture): number {
  return day.cars.reduce((sum, car) => sum + car.cashShop, 0);
}

async function expectOpen(
  closes: ClosesService,
  shopId: string,
  day: string,
): Promise<void> {
  try {
    await closes.assertAllPaidMechanicsLocked(shopId, day);
    throw new Error('expected MECHANICS_STILL_OPEN');
  } catch (error) {
    if (
      error instanceof Error &&
      error.message === 'expected MECHANICS_STILL_OPEN'
    ) {
      throw error;
    }
    expect(error).toBeInstanceOf(AppError);
    if (error instanceof AppError) {
      expect(error.code).toBe('MECHANICS_STILL_OPEN');
    }
  }
}

async function expectMarks(
  server: Parameters<typeof request>[0],
  cookie: string,
  jobs: Map<string, string>,
): Promise<void> {
  const day = JSON.parse(
    readFileSync(rashidDayFixturePath, 'utf8'),
  ) as RashidFixture;
  for (const car of day.cars) {
    const job = await readJob(server, cookie, jobs.get(car.plate)!);
    expect(job.body.cashShop).toBe(car.cashShop);
    expect(job.body.cashMechanic).toBe(car.cashMechanic);
    expect(job.body.shopShareBpsSnapshot).toBe(day.shopShareBps);
  }
}

async function payCar(
  server: Parameters<typeof request>[0],
  cookie: string,
  mechanicId: string,
  car: FixtureCar,
): Promise<string> {
  const jobId = await openJob(server, cookie, car.plate);
  await setMechanic(server, cookie, jobId, mechanicId);
  const products = new Map<string, string>();
  for (const [index, line] of car.lines.entries()) {
    if (line.kind === 'stock') {
      let productId = products.get(line.name);
      if (!productId) {
        productId = await createProduct(
          server,
          cookie,
          line.name,
          line.catalogPrice ?? line.unitPrice,
        );
        await receive(server, cookie, productId, line.qty, line.cost);
        products.set(line.name, productId);
      }
      const added = await request(server)
        .post(`/api/jobs/${jobId}/lines`)
        .set('Cookie', cookie)
        .send({
          productId,
          qty: line.qty,
          clientLineId: `close-${car.plate}-${index}`,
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
          clientLineId: `close-${car.plate}-${index}`,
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
    clientPaymentId: `close-${car.plate}`,
  });
  expect(paid.status).toBe(201);
  expect(paid.body.cashShop).toBe(car.cashShop);
  expect(paid.body.cashMechanic).toBe(car.cashMechanic);
  return jobId;
}

function readClose(
  server: Parameters<typeof request>[0],
  cookie: string,
  mechanicId: string,
) {
  return request(server).get(`/api/closes/${mechanicId}`).set('Cookie', cookie);
}

function saveClose(
  server: Parameters<typeof request>[0],
  cookie: string,
  mechanicId: string,
  body: Record<string, unknown>,
) {
  return request(server)
    .put(`/api/closes/${mechanicId}`)
    .set('Cookie', cookie)
    .send(body);
}

function readJob(
  server: Parameters<typeof request>[0],
  cookie: string,
  jobId: string,
) {
  return request(server).get(`/api/jobs/${jobId}`).set('Cookie', cookie);
}

async function openJob(
  server: Parameters<typeof request>[0],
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

async function shopWithAdmin(
  server: Parameters<typeof request>[0],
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
