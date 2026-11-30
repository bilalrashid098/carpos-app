import 'reflect-metadata';
/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-return */
import {
  Controller,
  Get,
  INestApplication,
  Post,
  UseGuards,
} from '@nestjs/common';
import { getModelToken } from '@nestjs/mongoose';
import { Test } from '@nestjs/testing';
import { ValidationPipe } from '@nestjs/common';
import type { MongoMemoryReplSet } from 'mongodb-memory-server';
import { Model } from 'mongoose';
import request from 'supertest';
import { AppModule } from '../app.module';
import { AuthGuard } from '../auth/auth.guard';
import { AuthModule } from '../auth/auth.module';
import { hashSecret } from '../common/passwords';
import {
  BillWrite,
  CurrentSession,
  Operational,
  ShopParam,
  ShopPermission,
} from '../common/decorators';
import type { SessionState } from '../common/session';
import { paidThroughFor } from '../common/shop-status';
import {
  mayPerform,
  permissions,
  rentPlan,
  role,
  type PermissionAction,
  type Role,
} from '../contract';
import { AuditEvent, Shop, User } from '../database';
import { startMemoryReplSet } from '../../test/support/memory-replset';

@Controller('probe')
@UseGuards(AuthGuard)
class ProbeController {
  @Post('create-shop')
  @ShopPermission('Create or suspend a shop')
  createShop(): { ok: true } {
    return { ok: true };
  }

  @Post('create-admin')
  @ShopPermission('Create the first shop admin')
  createAdmin(): { ok: true } {
    return { ok: true };
  }

  @Post('products')
  @Operational()
  @ShopPermission('Products, cost, barcode, stock-in')
  products(): { ok: true } {
    return { ok: true };
  }

  @Post('mechanic-percent')
  @Operational()
  @ShopPermission("Set a mechanic's percent")
  mechanicPercent(): { ok: true } {
    return { ok: true };
  }

  @Post('operators')
  @Operational()
  @ShopPermission('Add or disable an operator')
  operators(): { ok: true } {
    return { ok: true };
  }

  @Get('profit')
  @Operational()
  @ShopPermission('See parts profit and shop share')
  profit(): { ok: true } {
    return { ok: true };
  }

  @Post('jobs')
  @Operational()
  @BillWrite()
  @ShopPermission('Open a car and add parts')
  jobs(): { ok: true } {
    return { ok: true };
  }

  @Post('price')
  @Operational()
  @ShopPermission("Change this sale's price, down to cost")
  price(): { ok: true } {
    return { ok: true };
  }

  @Post('void')
  @Operational()
  @ShopPermission('Sell below cost, or void a bill')
  voidBill(): { ok: true } {
    return { ok: true };
  }

  @Post('cash-side')
  @Operational()
  @ShopPermission('Mark who has this bill')
  cashSide(): { ok: true } {
    return { ok: true };
  }

  @Post('outside')
  @Operational()
  @BillWrite()
  @ShopPermission('Add an outside part, with paid and charged')
  outside(): { ok: true } {
    return { ok: true };
  }

  @Get('outside-cost')
  @Operational()
  @ShopPermission('See outside cost on a later lookup')
  outsideCost(): { ok: true } {
    return { ok: true };
  }

  @Post('payment')
  @Operational()
  @BillWrite()
  @ShopPermission('Take payment, lookup phone or plate')
  payment(): { ok: true } {
    return { ok: true };
  }

  @Get('history')
  @Operational()
  @ShopPermission('Take payment, lookup phone or plate')
  history(@CurrentSession() session: SessionState): { shopId: string | null } {
    return { shopId: session.shopId };
  }

  @Post('returns')
  @Operational()
  @ShopPermission('Return a part from today')
  returns(): { ok: true } {
    return { ok: true };
  }

  @Post('close')
  @Operational()
  @ShopPermission('Change the pocket and close the labour')
  close(): { ok: true } {
    return { ok: true };
  }

  @Post('percent-today')
  @Operational()
  @ShopPermission("Change today's percent before closing")
  percentToday(): { ok: true } {
    return { ok: true };
  }

  @Post('drawer')
  @Operational()
  @ShopPermission('Count the drawer and lock the day')
  drawer(): { ok: true } {
    return { ok: true };
  }

  @Get('qty')
  @Operational()
  @ShopPermission('See quantity on hand')
  qty(): { ok: true } {
    return { ok: true };
  }

  @Get('shop/:shopId/profit')
  @Operational()
  @ShopParam('shopId')
  @ShopPermission('See parts profit and shop share')
  profitForShop(): { ok: true } {
    return { ok: true };
  }

  @Post('shop/:shopId/job')
  @Operational()
  @ShopParam('shopId')
  @BillWrite()
  @ShopPermission('Open a car and add parts')
  jobForShop(): { ok: true } {
    return { ok: true };
  }
}

const cells: {
  action: PermissionAction;
  method: 'get' | 'post';
  path: string;
}[] = [
  {
    action: 'Create or suspend a shop',
    method: 'post',
    path: '/api/probe/create-shop',
  },
  {
    action: 'Create the first shop admin',
    method: 'post',
    path: '/api/probe/create-admin',
  },
  {
    action: 'Products, cost, barcode, stock-in',
    method: 'post',
    path: '/api/probe/products',
  },
  {
    action: "Set a mechanic's percent",
    method: 'post',
    path: '/api/probe/mechanic-percent',
  },
  {
    action: 'Add or disable an operator',
    method: 'post',
    path: '/api/probe/operators',
  },
  {
    action: 'See parts profit and shop share',
    method: 'get',
    path: '/api/probe/profit',
  },
  {
    action: 'Open a car and add parts',
    method: 'post',
    path: '/api/probe/jobs',
  },
  {
    action: "Change this sale's price, down to cost",
    method: 'post',
    path: '/api/probe/price',
  },
  {
    action: 'Sell below cost, or void a bill',
    method: 'post',
    path: '/api/probe/void',
  },
  {
    action: 'Mark who has this bill',
    method: 'post',
    path: '/api/probe/cash-side',
  },
  {
    action: 'Add an outside part, with paid and charged',
    method: 'post',
    path: '/api/probe/outside',
  },
  {
    action: 'See outside cost on a later lookup',
    method: 'get',
    path: '/api/probe/outside-cost',
  },
  {
    action: 'Take payment, lookup phone or plate',
    method: 'post',
    path: '/api/probe/payment',
  },
  {
    action: 'Return a part from today',
    method: 'post',
    path: '/api/probe/returns',
  },
  {
    action: 'Change the pocket and close the labour',
    method: 'post',
    path: '/api/probe/close',
  },
  {
    action: "Change today's percent before closing",
    method: 'post',
    path: '/api/probe/percent-today',
  },
  {
    action: 'Count the drawer and lock the day',
    method: 'post',
    path: '/api/probe/drawer',
  },
  {
    action: 'See quantity on hand',
    method: 'get',
    path: '/api/probe/qty',
  },
];

describe('tenancy', () => {
  let replSet: MongoMemoryReplSet | undefined;
  let app: INestApplication | undefined;
  let shops: Model<Shop>;
  let audits: Model<AuditEvent>;
  let server: ReturnType<INestApplication['getHttpServer']>;
  let superCookie = '';
  let adminCookie = '';
  let otherAdminCookie = '';
  let operatorCookie = '';
  let shopA = '';
  let shopB = '';
  let operatorA = '';
  let operatorB = '';

  beforeAll(async () => {
    replSet = await startMemoryReplSet();
    process.env.MONGO_URI = replSet.getUri();
    process.env.COOKIE_SECRET = 'test-cookie-secret';
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule, AuthModule],
      controllers: [ProbeController],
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
    shops = app.get<Model<Shop>>(getModelToken(Shop.name));
    const users = app.get<Model<User>>(getModelToken(User.name));
    audits = app.get<Model<AuditEvent>>(getModelToken(AuditEvent.name));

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

    shopA = await createShop('Rashid Autos', 'Karachi', 'RASH');
    shopB = await createShop('Bilal Autos', 'Karachi', 'BILA');
    await createAdmin(shopA, 'amina@shop.test', '0300 1234567');
    await createAdmin(shopB, 'bilal@shop.test');
    adminCookie = await login('/api/auth/admin/login', {
      email: 'amina@shop.test',
      password: 'admin-password',
    });
    const phoneCookie = await login('/api/auth/admin/login', {
      phone: '03001234567',
      password: 'admin-password',
    });
    const phoneMe = await request(server)
      .get('/api/auth/me')
      .set('Cookie', phoneCookie);
    expect(phoneMe.body.shop.id).toBe(shopA);
    otherAdminCookie = await login('/api/auth/admin/login', {
      email: 'bilal@shop.test',
      password: 'admin-password',
    });
    const createdA = await createOperator(adminCookie, 'Counter', '2222');
    operatorA = createdA.id;
    const createdB = await createOperator(
      otherAdminCookie,
      'Counter B',
      '3333',
    );
    operatorB = createdB.id;
    operatorCookie = await login('/api/auth/operator/login', {
      shopCode: 'rash',
      pin: '2222',
    });
  });

  afterAll(async () => {
    await app?.close();
    delete process.env.MONGO_URI;
    await replSet?.stop();
  });

  it('walks the permission fixture with books closed', async () => {
    expect(cells.map((cell) => cell.action).sort()).toEqual(
      permissions.map((row) => row.action).sort(),
    );
    const actors: { role: Role; cookie: string }[] = [
      { role: role.super_admin, cookie: superCookie },
      { role: role.shop_admin, cookie: adminCookie },
      { role: role.operator, cookie: operatorCookie },
    ];
    for (const cell of cells) {
      for (const actor of actors) {
        const response = await request(server)
          [cell.method](cell.path)
          .set('Cookie', actor.cookie);
        if (mayPerform(actor.role, cell.action)) {
          expect(response.status).toBeLessThan(400);
        } else {
          expect(response.status).toBe(403);
        }
      }
    }
  });

  it('isolates both shops and ignores a shop id in the body', async () => {
    const listA = await request(server)
      .get('/api/operators')
      .set('Cookie', adminCookie);
    const listB = await request(server)
      .get('/api/operators')
      .set('Cookie', otherAdminCookie);
    expect(listA.status).toBe(200);
    expect(listB.status).toBe(200);
    expect(listA.body).toEqual([
      expect.objectContaining({ id: operatorA, shopId: shopA }),
    ]);
    expect(listB.body).toEqual([
      expect.objectContaining({ id: operatorB, shopId: shopB }),
    ]);

    const crossWrite = await request(server)
      .patch(`/api/operators/${operatorB}`)
      .set('Cookie', adminCookie)
      .send({ active: false });
    const crossBack = await request(server)
      .patch(`/api/operators/${operatorA}`)
      .set('Cookie', otherAdminCookie)
      .send({ active: false });
    expect(crossWrite.status).toBe(404);
    expect(crossBack.status).toBe(404);

    const moved = await request(server)
      .post('/api/operators')
      .set('Cookie', adminCookie)
      .send({ name: 'Extra', pin: '4444', shopId: shopB });
    expect(moved.status).toBe(201);
    expect(moved.body.shopId).toBe(shopA);

    const floatA = await request(server)
      .patch('/api/settings')
      .set('Cookie', adminCookie)
      .send({ openingFloat: 250, shopId: shopB });
    const readA = await request(server)
      .get('/api/settings')
      .set('Cookie', adminCookie);
    const readB = await request(server)
      .get('/api/settings')
      .set('Cookie', otherAdminCookie);
    expect(floatA.status).toBe(200);
    expect(readA.body).toEqual({ code: 'RASH', openingFloat: 250 });
    expect(readB.body).toEqual({ code: 'BILA', openingFloat: 0 });
  });

  it('uses one generic 401 for a bad shop code or PIN', async () => {
    const badPin = await request(server)
      .post('/api/auth/operator/login')
      .send({ shopCode: 'RASH', pin: '9999' });
    const badCode = await request(server)
      .post('/api/auth/operator/login')
      .send({ shopCode: 'NONE', pin: '2222' });
    expect(badPin.status).toBe(401);
    expect(badCode.status).toBe(401);
    expect(badPin.body).toEqual(badCode.body);
    expect(badPin.body).toEqual({ message: 'Unauthorized' });
  });

  it('rejects a colliding PIN, frees it when the other operator is disabled, and caps logins at three', async () => {
    const pinShop = await createShop('Pin Shop', 'Karachi', 'PINS');
    await createAdmin(pinShop, 'pin@shop.test');
    const pinAdmin = await login('/api/auth/admin/login', {
      email: 'pin@shop.test',
      password: 'admin-password',
    });
    const first = await createOperator(pinAdmin, 'One', '1111');
    await createOperator(pinAdmin, 'Two', '5555');
    const limited = await request(server)
      .post('/api/operators')
      .set('Cookie', pinAdmin)
      .send({ name: 'Three', pin: '6666' });
    expect(limited.status).toBe(409);
    expect(limited.body).toEqual({ code: 'LOGIN_LIMIT' });

    const collision = await request(server)
      .post(`/api/operators/${first.id}/pin`)
      .set('Cookie', pinAdmin)
      .send({ pin: '5555' });
    expect(collision.status).toBe(409);
    expect(collision.body).toEqual({ code: 'PIN_TAKEN' });

    const disable = await request(server)
      .patch(`/api/operators/${first.id}`)
      .set('Cookie', pinAdmin)
      .send({ active: false });
    expect(disable.status).toBe(200);
    const reused = await request(server)
      .post(
        `/api/operators/${(await createOperator(pinAdmin, 'Three', '6666')).id}/pin`,
      )
      .set('Cookie', pinAdmin)
      .send({ pin: '1111' });
    expect(reused.status).toBe(204);
    const enabled = await request(server)
      .patch(`/api/operators/${first.id}`)
      .set('Cookie', pinAdmin)
      .send({ active: true });
    expect(enabled.status).toBe(409);
    expect(enabled.body).toEqual({ code: 'PIN_TAKEN' });
  });

  it('sets monthly paid-through from today, then the next request becomes past_due', async () => {
    const before = new Date();
    const paid = await request(server)
      .post(`/api/shops/${shopA}/mark-paid`)
      .set('Cookie', superCookie)
      .send({ rentPlan: rentPlan.monthly });
    const after = new Date();
    expect(paid.status).toBe(200);
    expect(paid.body.status).toBe('active');
    expect([
      paidThroughFor(rentPlan.monthly, before),
      paidThroughFor(rentPlan.monthly, after),
    ]).toContain(paid.body.paidThrough);

    await shops.updateOne(
      { _id: shopA },
      { paidThrough: '2000-01-01', status: 'active' },
    );
    const me = await request(server)
      .get('/api/auth/me')
      .set('Cookie', adminCookie);
    expect(me.status).toBe(200);
    expect(me.body.shop.status).toBe('past_due');

    const bill = await request(server)
      .post('/api/probe/jobs')
      .set('Cookie', adminCookie);
    const stock = await request(server)
      .post('/api/probe/products')
      .set('Cookie', adminCookie);
    const drawer = await request(server)
      .post('/api/probe/drawer')
      .set('Cookie', adminCookie);
    const history = await request(server)
      .get('/api/probe/history')
      .set('Cookie', adminCookie);
    expect(bill.status).toBe(403);
    expect(bill.body).toEqual({ code: 'NEW_BILLS_STOPPED' });
    expect(stock.status).toBeLessThan(400);
    expect(drawer.status).toBeLessThan(400);
    expect(history.status).toBe(200);
    expect(history.body).toEqual({ shopId: shopA });

    await shops.updateOne(
      { _id: shopB },
      { status: 'active', paidThrough: '2000-01-01' },
    );
    const overdue = await request(server)
      .post(`/api/shops/${shopB}/mark-overdue`)
      .set('Cookie', superCookie);
    expect(overdue.status).toBe(200);
    expect(overdue.body.status).toBe('past_due');
  });

  it('lets a super admin read one open shop and blocks every write', async () => {
    await request(server)
      .post(`/api/shops/${shopA}/mark-paid`)
      .set('Cookie', superCookie)
      .send({ rentPlan: rentPlan.monthly });
    const opened = await request(server)
      .post(`/api/shops/${shopA}/books`)
      .set('Cookie', superCookie)
      .send({ reason: 'Check the drawer' });
    expect(opened.status).toBe(200);
    expect(opened.body.shopId).toBe(shopA);

    const readA = await request(server)
      .get(`/api/probe/shop/${shopA}/profit`)
      .set('Cookie', superCookie);
    const readB = await request(server)
      .get(`/api/probe/shop/${shopB}/profit`)
      .set('Cookie', superCookie);
    const write = await request(server)
      .post(`/api/probe/shop/${shopA}/job`)
      .set('Cookie', superCookie);
    const settings = await request(server)
      .patch('/api/settings')
      .set('Cookie', superCookie)
      .send({ openingFloat: 10 });
    const closedRead = await request(server)
      .get('/api/probe/profit')
      .set('Cookie', superCookie);
    expect(readA.status).toBe(200);
    expect(readB.status).toBe(403);
    expect(write.status).toBe(403);
    expect(settings.status).toBe(403);
    expect(closedRead.status).toBe(200);

    const openedAudit = await audits.countDocuments({
      action: 'books.open',
      shopId: shopA,
    });
    expect(openedAudit).toBe(1);

    const ended = await request(server)
      .post(`/api/shops/${shopA}/books/end`)
      .set('Cookie', superCookie);
    expect(ended.status).toBe(204);
    const after = await request(server)
      .get(`/api/probe/shop/${shopA}/profit`)
      .set('Cookie', superCookie);
    expect(after.status).toBe(403);
    const endedAudit = await audits.countDocuments({
      action: 'books.end',
      shopId: shopA,
    });
    expect(endedAudit).toBe(1);
  });

  it('blocks writes while suspended and still allows history', async () => {
    const suspended = await request(server)
      .post(`/api/shops/${shopA}/suspend`)
      .set('Cookie', superCookie);
    expect(suspended.status).toBe(200);
    expect(suspended.body.status).toBe('suspended');

    const stock = await request(server)
      .post('/api/probe/products')
      .set('Cookie', adminCookie);
    const bill = await request(server)
      .post('/api/probe/jobs')
      .set('Cookie', adminCookie);
    const settings = await request(server)
      .patch('/api/settings')
      .set('Cookie', adminCookie)
      .send({ openingFloat: 1 });
    const history = await request(server)
      .get('/api/probe/history')
      .set('Cookie', adminCookie);
    expect(stock.status).toBe(403);
    expect(stock.body).toEqual({ code: 'SHOP_SUSPENDED' });
    expect(bill.body).toEqual({ code: 'SHOP_SUSPENDED' });
    expect(settings.body).toEqual({ code: 'SHOP_SUSPENDED' });
    expect(history.status).toBe(200);

    const restored = await request(server)
      .post(`/api/shops/${shopA}/reactivate`)
      .set('Cookie', superCookie);
    expect(restored.status).toBe(200);
    expect(restored.body.status).toBe('active');
  });

  it('audits a shop code change and lists shops without operational fields', async () => {
    const updated = await request(server)
      .patch(`/api/shops/${shopB}`)
      .set('Cookie', superCookie)
      .send({ code: 'bilal2' });
    expect(updated.status).toBe(200);
    expect(updated.body.code).toBe('BILAL2');
    const audit = await audits.findOne({
      action: 'shop.code',
      shopId: shopB,
    });
    expect(audit?.meta).toEqual({ from: 'BILA', to: 'BILAL2' });

    const list = await request(server)
      .get('/api/shops')
      .set('Cookie', superCookie);
    expect(list.status).toBe(200);
    const item = (list.body as { id: string }[]).find(
      (shop) => shop.id === shopB,
    );
    expect(item && Object.keys(item).sort()).toEqual([
      'city',
      'id',
      'lastSaleAt',
      'name',
      'status',
    ]);
  });

  async function login(
    path: string,
    body: Record<string, string>,
  ): Promise<string> {
    const response = await request(server).post(path).send(body);
    expect(response.status).toBe(200);
    const raw = response.headers['set-cookie'];
    const line = Array.isArray(raw) ? raw[0] : raw;
    if (!line) {
      throw new Error('missing session cookie');
    }
    return line.split(';')[0] ?? line;
  }

  async function createShop(
    name: string,
    city: string,
    code: string,
  ): Promise<string> {
    const response = await request(server)
      .post('/api/shops')
      .set('Cookie', superCookie)
      .send({ name, city, code });
    expect(response.status).toBe(201);
    expect(response.body.status).toBe('trial');
    return String(response.body.id);
  }

  async function createAdmin(
    shopId: string,
    email: string,
    phone?: string,
  ): Promise<void> {
    const response = await request(server)
      .post(`/api/shops/${shopId}/admins`)
      .set('Cookie', superCookie)
      .send({
        name: 'Admin',
        password: 'admin-password',
        email,
        ...(phone ? { phone } : {}),
      });
    expect(response.status).toBe(201);
    if (phone) {
      expect(response.body.phone).toBe('923001234567');
    }
  }

  async function createOperator(
    cookie: string,
    name: string,
    pin: string,
  ): Promise<{ id: string }> {
    const response = await request(server)
      .post('/api/operators')
      .set('Cookie', cookie)
      .send({ name, pin });
    expect(response.status).toBe(201);
    return { id: String(response.body.id) };
  }
});
