import { MongoMemoryReplSet } from 'mongodb-memory-server';

export function startMemoryReplSet(): Promise<MongoMemoryReplSet> {
  return MongoMemoryReplSet.create({
    replSet: { count: 1, name: 'rs0' },
  });
}
