import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { InjectConnection } from '@nestjs/mongoose';
import { Connection, type ClientSession } from 'mongoose';

export type TransactionWork<T> = (session: ClientSession) => Promise<T>;

let connection: Connection | undefined;

/**
 * Feature modules call `runTransaction(work)`. The database module binds the
 * Nest connection. Callers pass the session to each write and do not open one.
 */
export function runTransaction<T>(work: TransactionWork<T>): Promise<T> {
  if (!connection) {
    return Promise.reject(new Error('Database connection is not ready'));
  }
  return connection.transaction((session) => work(session));
}

@Injectable()
export class DatabaseConnectionBinder implements OnModuleDestroy {
  constructor(@InjectConnection() private readonly bound: Connection) {
    connection = bound;
  }

  async onModuleDestroy(): Promise<void> {
    if (connection === this.bound) {
      connection = undefined;
    }
    await this.bound.close();
  }
}
