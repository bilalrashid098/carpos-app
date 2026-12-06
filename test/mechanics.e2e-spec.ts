/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-argument */
import { INestApplication } from '@nestjs/common';
import { getModelToken } from '@nestjs/mongoose';
import type { MongoMemoryReplSet } from 'mongodb-memory-server';
import { Model } from 'mongoose';
import request from 'supertest';
import { createApp } from '../src/create-app';
import { hashSecret } from '../src/common/passwords';
import { role } from '../src/contract';
import { User } from '../src/database';
import { startMemoryReplSet } from './support/memory-replset';

describe('mechanics e2e', () => {
  let replSet: MongoMemoryReplSet | undefined;
  let app: INestApplication | undefined;
  let adminCookie = '';
  let operatorCookie = '';
  let otherOperatorCookie = '';
  let otherShopId = '';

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
    const shopId = String(shop.body.id);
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
    otherShopId = String(other.body.id);
    await request(server)
      .post(`/api/shops/${otherShopId}/admins`)
      .set('Cookie', superCookie)
      .send({
        name: 'Bilal',
        email: 'bilal@other.test',
        password: 'other-password',
      });
    const otherLogin = await request(server)
      .post('/api/auth/admin/login')
      .send({ email: 'bilal@other.test', password: 'other-password' });
    const otherAdminCookie = sessionOf(
      cookieOf(otherLogin.headers['set-cookie']),
    );
    await request(server)
      .post('/api/operators')
      .set('Cookie', otherAdminCookie)
      .send({ name: 'Other counter', pin: '1357' });
    const otherOperatorLogin = await request(server)
      .post('/api/auth/operator/login')
      .send({ shopCode: 'OTHR', pin: '1357' });
    otherOperatorCookie = sessionOf(
      cookieOf(otherOperatorLogin.headers['set-cookie']),
    );
  });

  afterAll(async () => {
    await app?.close();
    delete process.env.MONGO_URI;
    await replSet?.stop();
  });

  it('lets an operator list mechanics and forbids create and update', async () => {
    const server = app!.getHttpServer();
    const created = await request(server)
      .post('/api/mechanics')
      .set('Cookie', adminCookie)
      .send({ name: 'Rashid', shopShareBps: 3000, shopId: otherShopId });
    expect(created.status).toBe(201);
    const mechanic = {
      id: String(created.body.id),
      name: 'Rashid',
      shopShareBps: 3000,
      active: true,
      balance: 0,
    };
    expect(created.body).toEqual(mechanic);

    const listed = await request(server)
      .get('/api/mechanics')
      .set('Cookie', operatorCookie);
    expect(listed.status).toBe(200);
    expect(listed.body).toEqual([
      {
        id: mechanic.id,
        name: 'Rashid',
        active: true,
        balance: 0,
      },
    ]);
    const adminListed = await request(server)
      .get('/api/mechanics')
      .set('Cookie', adminCookie);
    expect(adminListed.status).toBe(200);
    expect(adminListed.body).toEqual([mechanic]);

    const otherListed = await request(server)
      .get('/api/mechanics')
      .set('Cookie', otherOperatorCookie);
    expect(otherListed.status).toBe(200);
    expect(otherListed.body).toEqual([]);

    const deniedCreate = await request(server)
      .post('/api/mechanics')
      .set('Cookie', operatorCookie)
      .send({ name: 'Sneak', shopShareBps: 3000, shopId: otherShopId });
    expect(deniedCreate.status).toBe(403);

    const deniedUpdate = await request(server)
      .patch(`/api/mechanics/${mechanic.id}`)
      .set('Cookie', operatorCookie)
      .send({ name: 'Taken', shopShareBps: 1000, shopId: otherShopId });
    expect(deniedUpdate.status).toBe(403);

    const unchanged = await request(server)
      .get(`/api/mechanics/${mechanic.id}`)
      .set('Cookie', adminCookie);
    expect(unchanged.status).toBe(200);
    expect(unchanged.body).toEqual(mechanic);
  });
});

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
