import type { MongoMemoryReplSet } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import { startMemoryReplSet } from './support/memory-replset';

describe('MongoMemoryReplSet', () => {
  let replSet: MongoMemoryReplSet | undefined;

  beforeAll(async () => {
    replSet = await startMemoryReplSet();
    await mongoose.connect(replSet.getUri());
  });

  afterAll(async () => {
    await mongoose.disconnect();
    await replSet?.stop();
  });

  it('starts a writable replica set', async () => {
    const db = mongoose.connection.db;
    if (!db) {
      throw new Error('Mongo connection has no database handle');
    }

    const hello = (await db.admin().command({ hello: 1 })) as {
      setName?: string;
      isWritablePrimary?: boolean;
    };

    expect(hello.setName).toBe('rs0');
    expect(hello.isWritablePrimary).toBe(true);
  });
});
