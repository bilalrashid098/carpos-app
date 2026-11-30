import 'reflect-metadata';
/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-argument */
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { getModelToken } from '@nestjs/mongoose';
import { Test } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import type { MongoMemoryReplSet } from 'mongodb-memory-server';
import { Model } from 'mongoose';
import request from 'supertest';
import { AppModule } from '../app.module';
import { Job, Mechanic, Product, Shop } from '../database';
import { startMemoryReplSet } from '../../test/support/memory-replset';
import { demoProducts, demoShop } from './demo';
import { SeedModule } from './seed.module';
import { SeedService } from './seed.service';

describe('demo seed', () => {
  let replSet: MongoMemoryReplSet | undefined;
  let app: INestApplication | undefined;
  let server: ReturnType<INestApplication['getHttpServer']>;
  let shops: Model<Shop>;
  let products: Model<Product>;
  let mechanics: Model<Mechanic>;
  let jobs: Model<Job>;

  beforeAll(async () => {
    replSet = await startMemoryReplSet();
    process.env.MONGO_URI = replSet.getUri();
    process.env.COOKIE_SECRET = 'test-cookie-secret';
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule, SeedModule],
    }).compile();
    app = moduleRef.createNestApplication({ logger: false });
    app.setGlobalPrefix('api');
    app.use(cookieParser(process.env.COOKIE_SECRET));
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        transform: true,
        forbidNonWhitelisted: true,
      }),
    );
    await app.init();
    server = app.getHttpServer();
    shops = app.get<Model<Shop>>(getModelToken(Shop.name));
    products = app.get<Model<Product>>(getModelToken(Product.name));
    mechanics = app.get<Model<Mechanic>>(getModelToken(Mechanic.name));
    jobs = app.get<Model<Job>>(getModelToken(Job.name));
    const seed = app.get(SeedService);
    await seed.seed();
    await seed.seed();
  });

  afterAll(async () => {
    await app?.close();
    delete process.env.MONGO_URI;
    await replSet?.stop();
  });

  it('runs twice without duplicating the shop code or the barcodes', async () => {
    const shopRows = await shops.find({ code: demoShop.code });
    expect(shopRows).toHaveLength(1);
    const shop = shopRows[0];
    if (!shop) {
      throw new Error('missing demo shop');
    }
    expect(shop.openingFloat).toBe(demoShop.openingFloat);

    const parts = await products.find({ shopId: shop._id });
    expect(parts.map((part) => part.name).sort()).toEqual(
      demoProducts.map((part) => part.name).sort(),
    );
    expect(new Set(parts.map((part) => part.barcode)).size).toBe(parts.length);
    for (const item of demoProducts) {
      const part = parts.find((row) => row.name === item.name);
      expect(part?.catalogPrice).toBe(item.catalogPrice);
      expect(part?.cost).toBe(item.cost);
      expect(part?.qty).toBe(item.qty);
    }

    const rashid = await mechanics.find({ shopId: shop._id });
    expect(rashid).toHaveLength(1);
    expect(rashid[0]?.name).toBe(demoShop.mechanicName);
    expect(rashid[0]?.shopShareBps).toBe(demoShop.shopShareBps);
    expect(rashid[0]?.balance).toBe(0);
    expect(await jobs.countDocuments({ shopId: shop._id })).toBe(0);
  });

  it('signs in the admin and the operator', async () => {
    const admin = await request(server).post('/api/auth/admin/login').send({
      email: demoShop.adminEmail,
      password: demoShop.adminPassword,
    });
    expect(admin.status).toBe(200);
    expect(admin.body.role).toBe('shop_admin');
    expect(admin.body.shop.code).toBe(demoShop.code);

    const operator = await request(server)
      .post('/api/auth/operator/login')
      .send({ shopCode: demoShop.code, pin: demoShop.operatorPin });
    expect(operator.status).toBe(200);
    expect(operator.body.role).toBe('operator');
    expect(operator.body.shop.code).toBe(demoShop.code);
  });
});
