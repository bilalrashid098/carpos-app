import 'reflect-metadata';
/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-argument */
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { getModelToken } from '@nestjs/mongoose';
import { Test } from '@nestjs/testing';
import type { MongoMemoryReplSet } from 'mongodb-memory-server';
import { Model } from 'mongoose';
import request from 'supertest';
import { AppModule } from '../app.module';
import { karachiDay } from '../canonical';
import { hashSecret } from '../common/passwords';
import { shopIdOf } from '../common/doc-id';
import { role } from '../contract';
import { BalanceLedger, Job, User } from '../database';
import { startMemoryReplSet } from '../../test/support/memory-replset';
import { MechanicsService } from './mechanics.service';

type MechanicBody = {
  id: string;
  name: string;
  shopShareBps: number;
  active: boolean;
  balance: number;
};

describe('mechanics', () => {
  let replSet: MongoMemoryReplSet | undefined;
  let app: INestApplication | undefined;
  let server: ReturnType<INestApplication['getHttpServer']>;
  let mechanics: MechanicsService;
  let ledger: Model<BalanceLedger>;
  let jobs: Model<Job>;
  let superCookie = '';
  let adminCookie = '';
  let otherAdminCookie = '';
  let operatorCookie = '';
  let shopA = '';
  let shopB = '';
  let adminId = '';
  let mechanicId = '';

  beforeAll(async () => {
    replSet = await startMemoryReplSet();
    process.env.MONGO_URI = replSet.getUri();
    process.env.COOKIE_SECRET = 'test-cookie-secret';
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleRef.createNestApplication({ logger: false });
    app.setGlobalPrefix('api');
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        transform: true,
        forbidNonWhitelisted: true,
      }),
    );
    await app.init();
    server = app.getHttpServer();
    mechanics = app.get(MechanicsService);
    ledger = app.get<Model<BalanceLedger>>(getModelToken(BalanceLedger.name));
    jobs = app.get<Model<Job>>(getModelToken(Job.name));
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
    superCookie = await login('/api/auth/admin/login', {
      email: 'super@carpos.test',
      password: 'super-password',
    });
    shopA = await createShop('Rashid Autos', 'RASH');
    shopB = await createShop('Bilal Autos', 'BILA');
    await createAdmin(shopA, 'amina@shop.test');
    await createAdmin(shopB, 'bilal@shop.test');
    adminCookie = await login('/api/auth/admin/login', {
      email: 'amina@shop.test',
      password: 'admin-password',
    });
    otherAdminCookie = await login('/api/auth/admin/login', {
      email: 'bilal@shop.test',
      password: 'admin-password',
    });
    const me = await request(server)
      .get('/api/auth/me')
      .set('Cookie', adminCookie);
    expect(me.status).toBe(200);
    adminId = String(me.body.user.id);
    await request(server)
      .post('/api/operators')
      .set('Cookie', adminCookie)
      .send({ name: 'Counter', pin: '2222' })
      .expect(201);
    operatorCookie = await login('/api/auth/operator/login', {
      shopCode: 'RASH',
      pin: '2222',
    });
  });

  afterAll(async () => {
    await app?.close();
    delete process.env.MONGO_URI;
    await replSet?.stop();
  });

  it('creates a mechanic with a zero balance', async () => {
    const response = await request(server)
      .post('/api/mechanics')
      .set('Cookie', adminCookie)
      .send({ name: '  Rashid  ', shopShareBps: 3000, shopId: shopB });
    expect(response.status).toBe(201);
    const body = asMechanic(response.body);
    expect(Object.keys(body).sort()).toEqual([
      'active',
      'balance',
      'id',
      'name',
      'shopShareBps',
    ]);
    expect(body.name).toBe('Rashid');
    expect(body.shopShareBps).toBe(3000);
    expect(body.active).toBe(true);
    expect(body.balance).toBe(0);
    mechanicId = body.id;

    const listed = await request(server)
      .get('/api/mechanics')
      .set('Cookie', adminCookie);
    expect(listed.status).toBe(200);
    expect(listed.body).toEqual([body]);

    const otherList = await request(server)
      .get('/api/mechanics')
      .set('Cookie', otherAdminCookie);
    expect(otherList.status).toBe(200);
    expect(otherList.body).toEqual([]);
  });

  it('edits the standing percent without touching bills or the balance', async () => {
    expect(await jobs.countDocuments()).toBe(0);
    const response = await request(server)
      .patch(`/api/mechanics/${mechanicId}`)
      .set('Cookie', adminCookie)
      .send({ shopShareBps: 2500 });
    expect(response.status).toBe(200);
    const body = asMechanic(response.body);
    expect(body.shopShareBps).toBe(2500);
    expect(body.balance).toBe(0);
    expect(body.active).toBe(true);
    expect(await jobs.countDocuments()).toBe(0);
    expect(await ledger.countDocuments({ mechanicId })).toBe(0);
  });

  it('disables a mechanic', async () => {
    const response = await request(server)
      .patch(`/api/mechanics/${mechanicId}`)
      .set('Cookie', adminCookie)
      .send({ active: false });
    expect(response.status).toBe(200);
    expect(asMechanic(response.body).active).toBe(false);
    const loaded = await request(server)
      .get(`/api/mechanics/${mechanicId}`)
      .set('Cookie', adminCookie);
    expect(loaded.status).toBe(200);
    expect(asMechanic(loaded.body).active).toBe(false);
  });

  it('lets an operator list the session shop and still forbids create and update', async () => {
    const created = await request(server)
      .post('/api/mechanics')
      .set('Cookie', operatorCookie)
      .send({ name: 'Sneak', shopShareBps: 3000, shopId: shopB });
    expect(created.status).toBe(403);
    const edited = await request(server)
      .patch(`/api/mechanics/${mechanicId}`)
      .set('Cookie', operatorCookie)
      .send({ shopShareBps: 1000, shopId: shopB });
    expect(edited.status).toBe(403);
    const one = await request(server)
      .get(`/api/mechanics/${mechanicId}`)
      .set('Cookie', operatorCookie);
    expect(one.status).toBe(403);
    const listed = await request(server)
      .get('/api/mechanics')
      .set('Cookie', operatorCookie);
    expect(listed.status).toBe(200);
    expect(listed.body).toEqual([
      {
        id: mechanicId,
        name: 'Rashid',
        active: false,
        balance: 0,
      },
    ]);
    const adminListed = await request(server)
      .get('/api/mechanics')
      .set('Cookie', adminCookie);
    expect(adminListed.status).toBe(200);
    expect(adminListed.body).toEqual([
      {
        id: mechanicId,
        name: 'Rashid',
        shopShareBps: 2500,
        active: false,
        balance: 0,
      },
    ]);
  });

  it("returns 404 for another shop's mechanic", async () => {
    const loaded = await request(server)
      .get(`/api/mechanics/${mechanicId}`)
      .set('Cookie', otherAdminCookie);
    expect(loaded.status).toBe(404);
    const edited = await request(server)
      .patch(`/api/mechanics/${mechanicId}`)
      .set('Cookie', otherAdminCookie)
      .send({ name: 'Taken' });
    expect(edited.status).toBe(404);
    const missing = await request(server)
      .get('/api/mechanics/not-an-id')
      .set('Cookie', adminCookie);
    expect(missing.status).toBe(404);
  });

  it('keeps balance changes on the ledger methods', async () => {
    const rejected = await request(server)
      .patch(`/api/mechanics/${mechanicId}`)
      .set('Cookie', adminCookie)
      .send({ balance: 999 });
    expect(rejected.status).toBe(400);

    const opened = await mechanics.setOpeningBalance(
      shopA,
      mechanicId,
      500,
      adminId,
    );
    expect(opened.balance).toBe(500);
    expect(opened.shopShareBps).toBe(2500);

    await expect(
      mechanics.setOpeningBalance(shopB, mechanicId, 10, adminId),
    ).rejects.toMatchObject({ status: 404 });
    await expect(
      mechanics.setOpeningBalance(shopA, mechanicId, 10, adminId),
    ).rejects.toMatchObject({ status: 409 });

    const adjusted = await mechanics.adjust(
      shopA,
      mechanicId,
      -150,
      adminId,
      '  cash correction  ',
    );
    expect(adjusted.balance).toBe(350);

    const lines = await ledger.find({ mechanicId }).sort({ _id: 1 }).exec();
    expect(lines.map((line) => line.reason)).toEqual(['opening', 'adjustment']);
    expect(lines.map((line) => line.amount)).toEqual([500, -150]);
    expect(lines.map((line) => line.dayKey)).toEqual([
      karachiDay(new Date()),
      karachiDay(new Date()),
    ]);
    expect(lines.map((line) => shopIdOf(line.shopId))).toEqual([shopA, shopA]);
    expect(lines[1]?.note).toBe('cash correction');

    const percent = await request(server)
      .patch(`/api/mechanics/${mechanicId}`)
      .set('Cookie', adminCookie)
      .send({ shopShareBps: 2000 });
    expect(percent.status).toBe(200);
    expect(asMechanic(percent.body).balance).toBe(350);
    expect(asMechanic(percent.body).shopShareBps).toBe(2000);
    expect(await ledger.countDocuments({ mechanicId })).toBe(2);
    expect(await jobs.countDocuments()).toBe(0);
  });

  async function login(
    path: string,
    body: Record<string, string>,
  ): Promise<string> {
    const response = await request(server).post(path).send(body);
    expect(response.status).toBe(200);
    const raw: unknown = response.headers['set-cookie'];
    return cookieFrom(raw);
  }

  async function createShop(name: string, code: string): Promise<string> {
    const response = await request(server)
      .post('/api/shops')
      .set('Cookie', superCookie)
      .send({ name, city: 'Karachi', code });
    expect(response.status).toBe(201);
    return String(response.body.id);
  }

  async function createAdmin(shopId: string, email: string): Promise<void> {
    const response = await request(server)
      .post(`/api/shops/${shopId}/admins`)
      .set('Cookie', superCookie)
      .send({
        name: 'Admin',
        password: 'admin-password',
        email,
      });
    expect(response.status).toBe(201);
  }
});

function asMechanic(body: MechanicBody): MechanicBody {
  return body;
}

function cookieFrom(raw: unknown): string {
  const candidate: unknown = Array.isArray(raw) ? raw[0] : raw;
  if (typeof candidate !== 'string' || candidate.length === 0) {
    throw new Error('missing session cookie');
  }
  const end = candidate.indexOf(';');
  return end === -1 ? candidate : candidate.slice(0, end);
}
