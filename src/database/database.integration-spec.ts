import { getConnectionToken, getModelToken } from '@nestjs/mongoose';
import { Test, TestingModule } from '@nestjs/testing';
import type { MongoMemoryReplSet } from 'mongodb-memory-server';
import { Connection, Model, Types } from 'mongoose';
import { jobStatus } from '../contract';
import { startMemoryReplSet } from '../../test/support/memory-replset';
import { DatabaseModule } from './database.module';
import { runTransaction } from './run-transaction';
import { Customer } from './schemas/customer.schema';
import { DrawerCount } from './schemas/drawer-count.schema';
import { JobLine } from './schemas/job-line.schema';
import { Job } from './schemas/job.schema';
import { Product } from './schemas/product.schema';
import { Shop } from './schemas/shop.schema';
import { AuditEvent } from './schemas/audit-event.schema';

type IndexInfo = {
  key: Record<string, number>;
  unique?: boolean;
  partialFilterExpression?: Record<string, unknown>;
};

describe('database schemas', () => {
  let replSet: MongoMemoryReplSet | undefined;
  let moduleRef: TestingModule | undefined;
  let connection: Connection;
  let jobs: Model<Job>;
  let shops: Model<Shop>;
  let products: Model<Product>;
  let customers: Model<Customer>;
  let lines: Model<JobLine>;
  let drawers: Model<DrawerCount>;
  let audits: Model<AuditEvent>;

  beforeAll(async () => {
    replSet = await startMemoryReplSet();
    process.env.MONGO_URI = replSet.getUri();
    moduleRef = await Test.createTestingModule({
      imports: [DatabaseModule],
    }).compile();
    await moduleRef.init();
    connection = moduleRef.get<Connection>(getConnectionToken());
    jobs = moduleRef.get<Model<Job>>(getModelToken(Job.name));
    shops = moduleRef.get<Model<Shop>>(getModelToken(Shop.name));
    products = moduleRef.get<Model<Product>>(getModelToken(Product.name));
    customers = moduleRef.get<Model<Customer>>(getModelToken(Customer.name));
    lines = moduleRef.get<Model<JobLine>>(getModelToken(JobLine.name));
    drawers = moduleRef.get<Model<DrawerCount>>(
      getModelToken(DrawerCount.name),
    );
    audits = moduleRef.get<Model<AuditEvent>>(getModelToken(AuditEvent.name));

    for (const name of connection.modelNames()) {
      await connection.model(name).createIndexes();
    }
  });

  afterAll(async () => {
    await moduleRef?.close();
    delete process.env.MONGO_URI;
    await replSet?.stop();
  });

  async function indexesOf(indexes: Promise<unknown>): Promise<IndexInfo[]> {
    return (await indexes) as IndexInfo[];
  }

  function findIndex(indexes: IndexInfo[], key: Record<string, number>) {
    return indexes.find((index) => {
      const actual = Object.keys(index.key);
      const expected = Object.keys(key);
      return (
        actual.length === expected.length &&
        expected.every((field) => index.key[field] === key[field])
      );
    });
  }

  it('builds the indexes named in the data model', async () => {
    const shopIndexes = await indexesOf(shops.collection.indexes());
    expect(findIndex(shopIndexes, { code: 1 })).toMatchObject({ unique: true });

    const productIndexes = await indexesOf(products.collection.indexes());
    expect(findIndex(productIndexes, { shopId: 1, barcode: 1 })).toMatchObject({
      unique: true,
    });
    expect(findIndex(productIndexes, { shopId: 1, name: 1 })).toBeDefined();

    const customerIndexes = await indexesOf(customers.collection.indexes());
    expect(
      findIndex(customerIndexes, { shopId: 1, phoneCanonical: 1 }),
    ).toMatchObject({ unique: true });

    const jobIndexes = await indexesOf(jobs.collection.indexes());
    expect(
      findIndex(jobIndexes, { shopId: 1, status: 1, updatedAt: 1 }),
    ).toBeDefined();
    expect(findIndex(jobIndexes, { shopId: 1, plateKey: 1 })).toMatchObject({
      unique: true,
      partialFilterExpression: {
        status: jobStatus.open,
        plateKey: { $type: 'string' },
      },
    });

    const lineIndexes = await indexesOf(lines.collection.indexes());
    expect(
      findIndex(lineIndexes, { shopId: 1, clientLineId: 1 }),
    ).toMatchObject({ unique: true });
    expect(findIndex(lineIndexes, { shopId: 1, jobId: 1 })).toBeDefined();

    const drawerIndexes = await indexesOf(drawers.collection.indexes());
    expect(findIndex(drawerIndexes, { shopId: 1, dayKey: 1 })).toMatchObject({
      unique: true,
    });

    const auditIndexes = await indexesOf(audits.collection.indexes());
    expect(findIndex(auditIndexes, { shopId: 1, at: 1 })).toBeDefined();
  });

  it('rejects a second open job with the same plate in one shop', async () => {
    const shopId = new Types.ObjectId();
    const otherShopId = new Types.ObjectId();
    const open = {
      shopId,
      status: jobStatus.open,
      plateKey: 'LEA1234',
      plateDisplay: 'LEA-1234',
    };

    await jobs.create(open);
    await expect(jobs.create(open)).rejects.toMatchObject({ code: 11000 });
    await jobs.create({ ...open, shopId: otherShopId });
    await jobs.create({ ...open, status: jobStatus.paid });
  });

  it('allows more than one open walk-in', async () => {
    const shopId = new Types.ObjectId();
    await jobs.create({
      shopId,
      status: jobStatus.open,
      plateKey: null,
      plateDisplay: null,
    });
    await jobs.create({
      shopId,
      status: jobStatus.open,
      plateKey: null,
      plateDisplay: null,
    });

    await expect(
      jobs.countDocuments({ shopId, status: jobStatus.open, plateKey: null }),
    ).resolves.toBe(2);
  });

  it('rolls back a write when the transaction throws', async () => {
    const code = 'ROLL01';
    const shop = {
      name: 'Rollback Shop',
      city: 'Karachi',
      code,
      status: 'trial',
      trialEndsAt: new Date('2026-12-14T00:00:00.000Z'),
      openingFloat: 0,
    };

    await runTransaction(async (session) => {
      await shops.create([{ ...shop, code: 'KEEP01' }], { session });
    });
    await expect(
      runTransaction(async (session) => {
        await shops.create([shop], { session });
        throw new Error('fail the write');
      }),
    ).rejects.toThrow('fail the write');

    await expect(shops.countDocuments({ code })).resolves.toBe(0);
    await expect(shops.countDocuments({ code: 'KEEP01' })).resolves.toBe(1);
    await expect(
      shops.create({ ...shop, code: 'FLT001', openingFloat: 1.5 }),
    ).rejects.toThrow(/Int32/);
  });

  it('rejects audit changes through document methods and bulkWrite', async () => {
    const shopId = new Types.ObjectId();
    const saved = await audits.create({
      actorId: new Types.ObjectId(),
      shopId,
      action: 'open-books',
      entity: 'shop',
      entityId: shopId,
      at: new Date('2026-11-30T12:00:00.000Z'),
    });

    await expect(saved.updateOne({ action: 'changed' })).rejects.toThrow(
      /append-only/,
    );
    await expect(saved.deleteOne()).rejects.toThrow(/append-only/);
    await expect(
      audits.updateOne({ _id: saved._id }, { action: 'changed' }),
    ).rejects.toThrow(/append-only/);
    await expect(audits.deleteOne({ _id: saved._id })).rejects.toThrow(
      /append-only/,
    );
    await expect(
      audits.bulkWrite([
        {
          updateOne: {
            filter: { _id: saved._id },
            update: { $set: { action: 'changed' } },
          },
        },
      ]),
    ).rejects.toThrow(/append-only/);
    await expect(
      audits.bulkWrite([{ deleteOne: { filter: { _id: saved._id } } }]),
    ).rejects.toThrow(/append-only/);

    await audits.bulkWrite([
      {
        insertOne: {
          document: {
            actorId: new Types.ObjectId(),
            shopId,
            action: 'end-books',
            entity: 'shop',
            entityId: shopId,
            at: new Date('2026-11-30T13:00:00.000Z'),
          },
        },
      },
    ]);

    await expect(audits.countDocuments({ shopId })).resolves.toBe(2);
    await expect(audits.findById(saved._id)).resolves.toMatchObject({
      action: 'open-books',
    });
  });
});
