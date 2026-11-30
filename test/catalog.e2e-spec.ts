/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-argument */
import { INestApplication } from '@nestjs/common';
import { getModelToken } from '@nestjs/mongoose';
import type { MongoMemoryReplSet } from 'mongodb-memory-server';
import { Model } from 'mongoose';
import request from 'supertest';
import { createApp } from '../src/create-app';
import { AppError } from '../src/common/app-error';
import { hashSecret } from '../src/common/passwords';
import { role } from '../src/contract';
import { Product, Shop, User } from '../src/database';
import { StockService } from '../src/stock/stock.service';
import { startMemoryReplSet } from './support/memory-replset';

describe('catalog e2e', () => {
  let replSet: MongoMemoryReplSet | undefined;
  let app: INestApplication | undefined;
  let adminCookie = '';
  let operatorCookie = '';
  let superCookie = '';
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
    superCookie = sessionOf(cookieOf(superLogin.headers['set-cookie']));

    const shop = await request(server)
      .post('/api/shops')
      .set('Cookie', superCookie)
      .send({ name: 'Rashid Autos', city: 'Karachi', code: 'RASH' });
    expect(shop.status).toBe(201);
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
  });

  afterAll(async () => {
    await app?.close();
    delete process.env.MONGO_URI;
    await replSet?.stop();
  });

  it('receives quantity, cost, and a code', async () => {
    const server = app!.getHttpServer();
    const created = await request(server)
      .post('/api/products')
      .set('Cookie', adminCookie)
      .send({ name: 'Floor mats', catalogPrice: 4500, unit: 'pc' });
    expect(created.status).toBe(201);
    expect(created.body.cost).toBe(0);
    expect(created.body.qty).toBe(0);
    expect(created.body.barcode).toMatch(/^\d{12}$/);

    const typedQty = await request(server)
      .patch(`/api/products/${created.body.id}`)
      .set('Cookie', adminCookie)
      .send({ qty: 99 });
    expect(typedQty.status).toBe(400);

    const received = await request(server)
      .post('/api/stock-ins')
      .set('Cookie', adminCookie)
      .send({
        productId: created.body.id,
        qty: 4,
        unitCost: 2800,
        supplierName: 'Hanif',
      });
    expect(received.status).toBe(201);
    expect(received.body.product.qty).toBe(4);
    expect(received.body.product.cost).toBe(2800);
    expect(received.body.product.barcode).toBe(created.body.barcode);
    expect(received.body.movement.qty).toBe(4);
    expect(received.body.movement.unitCost).toBe(2800);
    expect(received.body.movement.supplierName).toBe('Hanif');

    const again = await request(server)
      .post('/api/stock-ins')
      .set('Cookie', adminCookie)
      .send({ productId: created.body.id, qty: 2, unitCost: 3000 });
    expect(again.status).toBe(201);
    expect(again.body.product.qty).toBe(6);
    expect(again.body.product.cost).toBe(3000);
    expect(again.body.product.barcode).toBe(created.body.barcode);
    expect(again.body.movement.supplierName).toBeNull();

    const label = await request(server)
      .get(`/api/products/${created.body.id}/label`)
      .set('Cookie', adminCookie);
    expect(label.status).toBe(200);
    expect(label.body).toEqual({
      name: 'Floor mats',
      barcode: created.body.barcode,
    });
  });

  it('two stock-ins in one shop cannot share a barcode', async () => {
    const server = app!.getHttpServer();
    const first = await request(server)
      .post('/api/products')
      .set('Cookie', adminCookie)
      .send({ name: 'LED strip', catalogPrice: 1800, unit: 'pc' });
    const second = await request(server)
      .post('/api/products')
      .set('Cookie', adminCookie)
      .send({ name: 'Android player', catalogPrice: 9500, unit: 'pc' });
    expect(first.status).toBe(201);
    expect(second.status).toBe(201);
    await request(server)
      .post('/api/stock-ins')
      .set('Cookie', adminCookie)
      .send({ productId: first.body.id, qty: 1, unitCost: 1100 });
    await request(server)
      .post('/api/stock-ins')
      .set('Cookie', adminCookie)
      .send({ productId: second.body.id, qty: 1, unitCost: 8000 });
    expect(first.body.barcode).not.toBe(second.body.barcode);

    const products = app!.get<Model<Product>>(getModelToken(Product.name));
    await expect(
      products.create({
        shopId,
        name: 'Copy',
        catalogPrice: 1,
        cost: 0,
        qty: 0,
        unit: 'pc',
        barcode: first.body.barcode,
        active: true,
      }),
    ).rejects.toThrow();

    const other = await request(server)
      .post('/api/shops')
      .set('Cookie', superCookie)
      .send({ name: 'Other Autos', city: 'Karachi', code: 'OTHR' });
    expect(other.status).toBe(201);
    await expect(
      products.create({
        shopId: other.body.id,
        name: 'Copy',
        catalogPrice: 1,
        cost: 0,
        qty: 0,
        unit: 'pc',
        barcode: first.body.barcode,
        active: true,
      }),
    ).resolves.toMatchObject({ barcode: first.body.barcode });
  });

  it('refuses operator create and hides cost', async () => {
    const server = app!.getHttpServer();
    const denied = await request(server)
      .post('/api/products')
      .set('Cookie', operatorCookie)
      .send({ name: 'Secret', catalogPrice: 100, unit: 'pc' });
    expect(denied.status).toBe(403);
    expectNoCostKey(denied.body);

    const stockDenied = await request(server)
      .post('/api/stock-ins')
      .set('Cookie', operatorCookie)
      .send({ productId: '507f1f77bcf86cd799439011', qty: 1, unitCost: 1 });
    expect(stockDenied.status).toBe(403);
    expectNoCostKey(stockDenied.body);

    const found = await request(server)
      .get('/api/products')
      .query({ q: 'mats floor' })
      .set('Cookie', operatorCookie);
    expect(found.status).toBe(200);
    expect(found.body).toEqual([
      expect.objectContaining({
        name: 'Floor mats',
        qty: 6,
        sellPrice: 4500,
      }),
    ]);
    expectNoCostKey(found.body);
    expect(JSON.stringify(found.body)).not.toContain('"cost"');

    const exact = await request(server)
      .get('/api/products')
      .query({ barcode: found.body[0].barcode })
      .set('Cookie', operatorCookie);
    expect(exact.body).toEqual(found.body);
    expectNoCostKey(exact.body);
  });

  it('lets one of two parallel issues take the last unit', async () => {
    const server = app!.getHttpServer();
    const created = await request(server)
      .post('/api/products')
      .set('Cookie', adminCookie)
      .send({ name: 'Last bulb', catalogPrice: 200, unit: 'pc' });
    const received = await request(server)
      .post('/api/stock-ins')
      .set('Cookie', adminCookie)
      .send({ productId: created.body.id, qty: 1, unitCost: 80 });
    expect(received.body.product.qty).toBe(1);

    const stock = app!.get(StockService);
    await expect(stock.issue(created.body.id, 2)).rejects.toMatchObject({
      code: 'STOCK_SHORT',
    });

    const results = await Promise.allSettled([
      stock.issue(created.body.id, 1),
      stock.issue(created.body.id, 1),
    ]);
    const won = results.filter((result) => result.status === 'fulfilled');
    const lost = results.filter((result) => result.status === 'rejected');
    expect(won).toHaveLength(1);
    expect(lost).toHaveLength(1);
    const reason = lost[0]?.status === 'rejected' ? lost[0].reason : null;
    expect(reason).toBeInstanceOf(AppError);
    expect((reason as AppError).code).toBe('STOCK_SHORT');

    const products = app!.get<Model<Product>>(getModelToken(Product.name));
    const stored = await products.findById(created.body.id);
    expect(stored?.qty).toBe(0);

    await stock.restore(created.body.id, 1);
    const restored = await products.findById(created.body.id);
    expect(restored?.qty).toBe(1);
  });

  it('accepts stock-in while past due and refuses it while suspended', async () => {
    const server = app!.getHttpServer();
    const shops = app!.get<Model<Shop>>(getModelToken(Shop.name));
    await shops.updateOne(
      { _id: shopId },
      { status: 'active', paidThrough: '2000-01-01' },
    );

    const created = await request(server)
      .post('/api/products')
      .set('Cookie', adminCookie)
      .send({ name: 'Past due pad', catalogPrice: 500, unit: 'pc' });
    expect(created.status).toBe(201);
    const received = await request(server)
      .post('/api/stock-ins')
      .set('Cookie', adminCookie)
      .send({ productId: created.body.id, qty: 3, unitCost: 120 });
    expect(received.status).toBe(201);
    expect(received.body.product.qty).toBe(3);
    expect(received.body.product.cost).toBe(120);

    const me = await request(server)
      .get('/api/auth/me')
      .set('Cookie', adminCookie);
    expect(me.body.shop.status).toBe('past_due');

    await request(server)
      .post(`/api/shops/${shopId}/suspend`)
      .set('Cookie', superCookie);
    const blocked = await request(server)
      .post('/api/stock-ins')
      .set('Cookie', adminCookie)
      .send({ productId: created.body.id, qty: 1, unitCost: 120 });
    expect(blocked.status).toBe(403);
    expect(blocked.body).toEqual({ code: 'SHOP_SUSPENDED' });
  });
});

function expectNoCostKey(value: unknown): void {
  if (Array.isArray(value)) {
    for (const item of value) {
      expectNoCostKey(item);
    }
    return;
  }
  if (typeof value === 'object' && value !== null) {
    expect(Object.prototype.hasOwnProperty.call(value, 'cost')).toBe(false);
    for (const nested of Object.values(value as Record<string, unknown>)) {
      expectNoCostKey(nested);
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
