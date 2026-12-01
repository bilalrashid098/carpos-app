/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-argument */
import { INestApplication } from '@nestjs/common';
import { getModelToken } from '@nestjs/mongoose';
import type { MongoMemoryReplSet } from 'mongodb-memory-server';
import { Model, Types } from 'mongoose';
import request from 'supertest';
import { karachiDay } from '../src/canonical';
import { createApp } from '../src/create-app';
import { hashSecret } from '../src/common/passwords';
import { role } from '../src/contract';
import { DrawerCount, Job, Product, User } from '../src/database';
import { OutsideReads } from '../src/outside';
import { startMemoryReplSet } from './support/memory-replset';

describe('outside lines e2e', () => {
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
      email: 'super-outside@carpos.test',
      phone: null,
      passwordHash: await hashSecret('super-password'),
      pinHash: null,
      active: true,
    });

    const server = app.getHttpServer();
    const superLogin = await request(server)
      .post('/api/auth/admin/login')
      .send({ email: 'super-outside@carpos.test', password: 'super-password' });
    const superCookie = sessionOf(cookieOf(superLogin.headers['set-cookie']));

    const shop = await request(server)
      .post('/api/shops')
      .set('Cookie', superCookie)
      .send({ name: 'Rashid Autos', city: 'Karachi', code: 'OUT1' });
    shopId = String(shop.body.id);
    await request(server)
      .post(`/api/shops/${shopId}/admins`)
      .set('Cookie', superCookie)
      .send({
        name: 'Amina',
        email: 'amina-outside@shop.test',
        password: 'admin-password',
      });
    const adminLogin = await request(server)
      .post('/api/auth/admin/login')
      .send({ email: 'amina-outside@shop.test', password: 'admin-password' });
    adminCookie = sessionOf(cookieOf(adminLogin.headers['set-cookie']));

    await request(server)
      .post('/api/operators')
      .set('Cookie', adminCookie)
      .send({ name: 'Counter', pin: '1357' });
    const operatorLogin = await request(server)
      .post('/api/auth/operator/login')
      .send({ shopCode: 'OUT1', pin: '1357' });
    operatorCookie = sessionOf(cookieOf(operatorLogin.headers['set-cookie']));

    const other = await request(server)
      .post('/api/shops')
      .set('Cookie', superCookie)
      .send({ name: 'Other Autos', city: 'Karachi', code: 'OUT2' });
    await request(server)
      .post(`/api/shops/${other.body.id}/admins`)
      .set('Cookie', superCookie)
      .send({
        name: 'Bilal',
        email: 'bilal-outside@other.test',
        password: 'other-password',
      });
    const otherLogin = await request(server)
      .post('/api/auth/admin/login')
      .send({ email: 'bilal-outside@other.test', password: 'other-password' });
    otherCookie = sessionOf(cookieOf(otherLogin.headers['set-cookie']));
  });

  afterAll(async () => {
    await app?.close();
    delete process.env.MONGO_URI;
    await replSet?.stop();
  });

  it('leaves shelf quantity unchanged and hides paid from the operator', async () => {
    const server = app!.getHttpServer();
    const productId = await createProduct(server, adminCookie, 'Shelf bulb');
    await receive(server, adminCookie, productId, 5, 50);
    const jobId = await openJob(server, operatorCookie, 'LEA-9001');

    const added = await request(server)
      .post(`/api/jobs/${jobId}/outside-lines`)
      .set('Cookie', operatorCookie)
      .send({
        name: 'Android player',
        from: 'Hanif',
        paid: 8000,
        charge: 9500,
        paidBy: 'shop',
        clientLineId: 'out-player',
      });
    expect(added.status).toBe(201);
    expect(added.body.kind).toBe('outside');
    expect(added.body.outsideCharge).toBe(9500);
    expectOperatorOutside(added.body);

    const retried = await request(server)
      .post(`/api/jobs/${jobId}/outside-lines`)
      .set('Cookie', operatorCookie)
      .send({
        name: 'Android player',
        from: 'Hanif',
        paid: 1,
        charge: 9500,
        paidBy: 'shop',
        clientLineId: 'out-player',
      });
    expect(retried.status).toBe(201);
    expect(retried.body.id).toBe(added.body.id);
    expectOperatorOutside(retried.body);

    const product = await app!
      .get<Model<Product>>(getModelToken(Product.name))
      .findById(productId);
    expect(product?.qty).toBe(5);

    const refused = await request(server)
      .post(`/api/jobs/${jobId}/outside-lines`)
      .set('Cookie', operatorCookie)
      .send({
        name: 'Mats',
        from: 'Hanif',
        paid: 100,
        charge: 200,
        paidBy: 'shop',
        clientLineId: 'not-stock',
        kind: 'stock',
      });
    expect(refused.status).toBe(400);
    const afterRefusal = await app!
      .get<Model<Product>>(getModelToken(Product.name))
      .findById(productId);
    expect(afterRefusal?.qty).toBe(5);
  });

  it('counts shop cash on the save day and he-paid on the mechanic', async () => {
    const server = app!.getHttpServer();
    const mechanic = await request(server)
      .post('/api/mechanics')
      .set('Cookie', adminCookie)
      .send({ name: 'Rashid', shopShareBps: 3000 });
    expect(mechanic.status).toBe(201);
    const jobId = await openJob(server, operatorCookie, 'KHI-8821');
    const assigned = await request(server)
      .patch(`/api/jobs/${jobId}`)
      .set('Cookie', operatorCookie)
      .send({ mechanicId: mechanic.body.id });
    expect(assigned.status).toBe(200);
    const reads = app!.get(OutsideReads);
    const shopBefore = await reads.shopPaidOn(shopId, karachiDay(new Date()));

    const shopPaid = await request(server)
      .post(`/api/jobs/${jobId}/outside-lines`)
      .set('Cookie', adminCookie)
      .send({
        name: 'Player',
        from: 'Hanif',
        paid: 8000,
        charge: 9500,
        paidBy: 'shop',
        clientLineId: 'shop-paid',
      });
    expect(shopPaid.status).toBe(201);
    expect(shopPaid.body.outsidePaid).toBe(8000);
    expect(shopPaid.body.outsideFrom).toBe('Hanif');
    expect(shopPaid.body.profit).toBe(1500);

    const hePaid = await request(server)
      .post(`/api/jobs/${jobId}/outside-lines`)
      .set('Cookie', operatorCookie)
      .send({
        name: 'Oil',
        from: 'Hanif',
        paid: 500,
        charge: 700,
        paidBy: 'mechanic',
        clientLineId: 'he-paid',
      });
    expect(hePaid.status).toBe(201);
    expectOperatorOutside(hePaid.body);

    const saveDay = String(shopPaid.body.dayKey);
    expect(await reads.shopPaidOn(shopId, saveDay)).toBe(shopBefore + 8000);
    expect(
      await reads.hePaidForMechanic(shopId, mechanic.body.id, saveDay),
    ).toBe(500);

    const tomorrow = karachiDay(
      new Date(
        new Date(`${saveDay}T00:00:00.000+05:00`).getTime() + 86_400_000,
      ),
    );
    await app!.get<Model<Job>>(getModelToken(Job.name)).updateOne(
      { _id: jobId },
      {
        status: 'paid',
        dayKey: tomorrow,
        paidAt: new Date(`${tomorrow}T12:00:00.000+05:00`),
      },
    );
    expect(await reads.shopPaidOn(shopId, saveDay)).toBe(shopBefore + 8000);
    expect(await reads.shopPaidOn(shopId, tomorrow)).toBe(0);
    expect(
      await reads.hePaidForMechanic(shopId, mechanic.body.id, tomorrow),
    ).toBe(0);

    const returned = await request(server)
      .delete(`/api/jobs/${jobId}/outside-lines/${shopPaid.body.id}`)
      .set('Cookie', operatorCookie);
    expect(returned.status).toBe(409);
    expect(await reads.shopPaidOn(shopId, saveDay)).toBe(shopBefore + 8000);
  });

  it('adds, lists, and deletes an outside line', async () => {
    const server = app!.getHttpServer();
    const reads = app!.get(OutsideReads);
    const jobId = await openJob(server, operatorCookie, 'LEA-1002');
    const added = await request(server)
      .post(`/api/jobs/${jobId}/outside-lines`)
      .set('Cookie', operatorCookie)
      .send({
        name: 'Wiper',
        from: 'Saddar',
        paid: 300,
        charge: 450,
        paidBy: 'shop',
        clientLineId: 'wiper-1',
      });
    expect(added.status).toBe(201);
    const saveDay = String(added.body.dayKey);
    const before = await reads.shopPaidOn(shopId, saveDay);

    const hidden = await request(server)
      .get('/api/outside-lines')
      .set('Cookie', operatorCookie);
    expect(hidden.status).toBe(403);

    const list = await request(server)
      .get('/api/outside-lines')
      .set('Cookie', adminCookie);
    expect(list.status).toBe(200);
    const row = (list.body as { clientLineId: string }[]).find(
      (line) => line.clientLineId === 'wiper-1',
    );
    expect(row).toMatchObject({
      name: 'Wiper',
      outsideFrom: 'Saddar',
      outsidePaid: 300,
      outsideCharge: 450,
      jobId,
      plateDisplay: 'LEA-1002',
      profit: 150,
    });

    const otherList = await request(server)
      .get('/api/outside-lines')
      .set('Cookie', otherCookie);
    expect(otherList.status).toBe(200);
    expect(otherList.body).toEqual([]);

    const removed = await request(server)
      .delete(`/api/jobs/${jobId}/outside-lines/${added.body.id}`)
      .set('Cookie', operatorCookie);
    expect(removed.status).toBe(204);

    const after = await request(server)
      .get('/api/outside-lines')
      .set('Cookie', adminCookie);
    expect(
      (after.body as { clientLineId: string }[]).some(
        (line) => line.clientLineId === 'wiper-1',
      ),
    ).toBe(false);
    expect(await reads.shopPaidOn(shopId, saveDay)).toBe(before - 300);
  });

  it('prefills from from the last outside shop today', async () => {
    const server = app!.getHttpServer();
    const jobId = await openJob(server, adminCookie);
    const first = await request(server)
      .post(`/api/jobs/${jobId}/outside-lines`)
      .set('Cookie', adminCookie)
      .send({
        name: 'Bulb',
        from: 'Hanif',
        paid: 100,
        charge: 150,
        paidBy: 'shop',
        clientLineId: 'from-1',
      });
    expect(first.status).toBe(201);

    const prefill = await request(server)
      .get('/api/outside-lines/last-from')
      .set('Cookie', operatorCookie);
    expect(prefill.status).toBe(200);
    expect(prefill.body.from).toBe('Hanif');

    const second = await request(server)
      .post(`/api/jobs/${jobId}/outside-lines`)
      .set('Cookie', operatorCookie)
      .send({
        name: 'Fuse',
        from: '   ',
        paid: 20,
        charge: 40,
        paidBy: 'shop',
        clientLineId: 'from-2',
      });
    expect(second.status).toBe(201);
    const list = await request(server)
      .get('/api/outside-lines')
      .set('Cookie', adminCookie);
    const row = (
      list.body as { clientLineId: string; outsideFrom: string }[]
    ).find((line) => line.clientLineId === 'from-2');
    expect(row?.outsideFrom).toBe('Hanif');
  });

  it('refuses delete when the line day already has a drawer count', async () => {
    const server = app!.getHttpServer();
    const reads = app!.get(OutsideReads);
    const jobId = await openJob(server, operatorCookie);
    const beforeDay = karachiDay(new Date());
    const before = await reads.shopPaidOn(shopId, beforeDay);
    const added = await request(server)
      .post(`/api/jobs/${jobId}/outside-lines`)
      .set('Cookie', operatorCookie)
      .send({
        name: 'Clamp',
        from: 'Hanif',
        paid: 80,
        charge: 120,
        paidBy: 'shop',
        clientLineId: 'clamp-1',
      });
    expect(added.status).toBe(201);
    await app!.get<Model<DrawerCount>>(getModelToken(DrawerCount.name)).create({
      shopId,
      dayKey: added.body.dayKey,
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
      userId: new Types.ObjectId(),
    });

    const removed = await request(server)
      .delete(`/api/jobs/${jobId}/outside-lines/${added.body.id}`)
      .set('Cookie', adminCookie);
    expect(removed.status).toBe(409);
    expect(removed.body.code).toBe('DAY_LOCKED');
    expect(await reads.shopPaidOn(shopId, String(added.body.dayKey))).toBe(
      before + 80,
    );
  });
});

async function openJob(
  server: Parameters<typeof request>[0],
  cookie: string,
  plate?: string,
): Promise<string> {
  const opened = await request(server)
    .post('/api/jobs')
    .set('Cookie', cookie)
    .send(plate ? { plate } : {});
  expect(opened.status).toBe(201);
  return String(opened.body.jobId);
}

async function createProduct(
  server: Parameters<typeof request>[0],
  cookie: string,
  name: string,
): Promise<string> {
  const created = await request(server)
    .post('/api/products')
    .set('Cookie', cookie)
    .send({ name, catalogPrice: 200, unit: 'pc' });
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

const hiddenKeys = [
  'paid',
  'outsidePaid',
  'cost',
  'outsideFrom',
  'profit',
  'catalogPrice',
  'unitPrice',
  'productId',
];

function expectOperatorOutside(value: unknown): void {
  if (Array.isArray(value)) {
    for (const item of value) {
      expectOperatorOutside(item);
    }
    return;
  }
  if (typeof value === 'object' && value !== null) {
    for (const key of hiddenKeys) {
      expect(Object.prototype.hasOwnProperty.call(value, key)).toBe(false);
    }
    for (const nested of Object.values(value as Record<string, unknown>)) {
      expectOperatorOutside(nested);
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
