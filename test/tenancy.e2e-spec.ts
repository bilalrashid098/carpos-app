/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-argument */
import { INestApplication } from '@nestjs/common';
import { getModelToken } from '@nestjs/mongoose';
import type { MongoMemoryReplSet } from 'mongodb-memory-server';
import { Model } from 'mongoose';
import request from 'supertest';
import { createApp } from '../src/create-app';
import { hashSecret } from '../src/common/passwords';
import { role } from '../src/contract';
import { AuditEvent, User } from '../src/database';
import { startMemoryReplSet } from './support/memory-replset';

describe('tenancy e2e', () => {
  let replSet: MongoMemoryReplSet | undefined;
  let app: INestApplication | undefined;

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
  });

  afterAll(async () => {
    await app?.close();
    delete process.env.MONGO_URI;
    await replSet?.stop();
  });

  it('logs in, suspends a shop, and opens its books', async () => {
    const server = app!.getHttpServer();
    const superLogin = await request(server)
      .post('/api/auth/admin/login')
      .send({ email: 'super@carpos.test', password: 'super-password' });
    expect(superLogin.status).toBe(200);
    expect(superLogin.body.role).toBe(role.super_admin);
    const superCookie = cookieOf(superLogin.headers['set-cookie']);
    expect(superCookie).toContain('HttpOnly');

    const shop = await request(server)
      .post('/api/shops')
      .set('Cookie', sessionOf(superCookie))
      .send({ name: 'Rashid Autos', city: 'Karachi', code: 'RASH' });
    expect(shop.status).toBe(201);
    const shopId = String(shop.body.id);

    const admin = await request(server)
      .post(`/api/shops/${shopId}/admins`)
      .set('Cookie', sessionOf(superCookie))
      .send({
        name: 'Amina',
        email: 'amina@shop.test',
        password: 'admin-password',
      });
    expect(admin.status).toBe(201);

    const adminLogin = await request(server)
      .post('/api/auth/admin/login')
      .send({ email: 'amina@shop.test', password: 'admin-password' });
    expect(adminLogin.status).toBe(200);
    const adminCookie = sessionOf(cookieOf(adminLogin.headers['set-cookie']));

    const operator = await request(server)
      .post('/api/operators')
      .set('Cookie', adminCookie)
      .send({ name: 'Counter', pin: '2468' });
    expect(operator.status).toBe(201);
    const operatorLogin = await request(server)
      .post('/api/auth/operator/login')
      .send({ shopCode: 'RASH', pin: '2468' });
    expect(operatorLogin.status).toBe(200);
    expect(operatorLogin.body.role).toBe(role.operator);
    expect(operatorLogin.body.shop.code).toBe('RASH');

    const suspended = await request(server)
      .post(`/api/shops/${shopId}/suspend`)
      .set('Cookie', sessionOf(superCookie));
    expect(suspended.body.status).toBe('suspended');
    const blocked = await request(server)
      .patch('/api/settings')
      .set('Cookie', adminCookie)
      .send({ openingFloat: 100 });
    expect(blocked.status).toBe(403);
    expect(blocked.body).toEqual({ code: 'SHOP_SUSPENDED' });
    const stillReading = await request(server)
      .get('/api/auth/me')
      .set('Cookie', adminCookie);
    expect(stillReading.status).toBe(200);
    expect(stillReading.body.shop.status).toBe('suspended');

    await request(server)
      .post(`/api/shops/${shopId}/reactivate`)
      .set('Cookie', sessionOf(superCookie));
    const books = await request(server)
      .post(`/api/shops/${shopId}/books`)
      .set('Cookie', sessionOf(superCookie))
      .send({ reason: 'Morning check' });
    expect(books.status).toBe(200);
    expect(books.body.shopName).toBe('Rashid Autos');

    const read = await request(server)
      .get('/api/settings')
      .set('Cookie', sessionOf(superCookie));
    const write = await request(server)
      .patch('/api/settings')
      .set('Cookie', sessionOf(superCookie))
      .send({ openingFloat: 50 });
    expect(read.status).toBe(200);
    expect(read.body.code).toBe('RASH');
    expect(write.status).toBe(403);

    const audits = app!.get<Model<AuditEvent>>(getModelToken(AuditEvent.name));
    const opened = await audits.countDocuments({
      action: 'books.open',
      shopId,
    });
    expect(opened).toBe(1);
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
