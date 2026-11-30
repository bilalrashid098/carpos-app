import { Module } from '@nestjs/common';
import { getConnectionToken, getModelToken } from '@nestjs/mongoose';
import mongoose, { type Connection } from 'mongoose';
import { DatabaseConnectionBinder } from './run-transaction';
import { AuditEvent, AuditEventSchema } from './schemas/audit-event.schema';
import {
  BalanceLedger,
  BalanceLedgerSchema,
} from './schemas/balance-ledger.schema';
import { BookAccess, BookAccessSchema } from './schemas/book-access.schema';
import { Customer, CustomerSchema } from './schemas/customer.schema';
import { DrawerCount, DrawerCountSchema } from './schemas/drawer-count.schema';
import { JobLine, JobLineSchema } from './schemas/job-line.schema';
import { Job, JobSchema } from './schemas/job.schema';
import { LabourClose, LabourCloseSchema } from './schemas/labour-close.schema';
import { Mechanic, MechanicSchema } from './schemas/mechanic.schema';
import { PriceChange, PriceChangeSchema } from './schemas/price-change.schema';
import { Product, ProductSchema } from './schemas/product.schema';
import { Return, ReturnSchema } from './schemas/return.schema';
import { Shop, ShopSchema } from './schemas/shop.schema';
import {
  StockMovement,
  StockMovementSchema,
} from './schemas/stock-movement.schema';
import { User, UserSchema } from './schemas/user.schema';
import {
  VoidReversal,
  VoidReversalSchema,
} from './schemas/void-reversal.schema';

const databaseModels = [
  { name: Shop.name, schema: ShopSchema },
  { name: User.name, schema: UserSchema },
  { name: Mechanic.name, schema: MechanicSchema },
  { name: Product.name, schema: ProductSchema },
  { name: StockMovement.name, schema: StockMovementSchema },
  { name: Customer.name, schema: CustomerSchema },
  { name: Job.name, schema: JobSchema },
  { name: JobLine.name, schema: JobLineSchema },
  { name: PriceChange.name, schema: PriceChangeSchema },
  { name: Return.name, schema: ReturnSchema },
  { name: VoidReversal.name, schema: VoidReversalSchema },
  { name: LabourClose.name, schema: LabourCloseSchema },
  { name: DrawerCount.name, schema: DrawerCountSchema },
  { name: BalanceLedger.name, schema: BalanceLedgerSchema },
  { name: AuditEvent.name, schema: AuditEventSchema },
  { name: BookAccess.name, schema: BookAccessSchema },
];

function openConnection(): Promise<Connection> {
  const uri = process.env.MONGO_URI;
  if (typeof uri !== 'string' || uri.length === 0) {
    return Promise.resolve(mongoose.createConnection());
  }
  return mongoose
    .createConnection(uri, { serverSelectionTimeoutMS: 10_000 })
    .asPromise();
}

const modelProviders = databaseModels.map(({ name, schema }) => ({
  provide: getModelToken(name),
  inject: [getConnectionToken()],
  useFactory: async (connection: Connection) => {
    const model = connection.model(name, schema);
    if (Number(connection.readyState) === 1) {
      await model.init();
    }
    return model;
  },
}));

@Module({
  providers: [
    {
      provide: getConnectionToken(),
      useFactory: openConnection,
    },
    ...modelProviders,
    DatabaseConnectionBinder,
  ],
  exports: [
    getConnectionToken(),
    ...databaseModels.map(({ name }) => getModelToken(name)),
  ],
})
export class DatabaseModule {}
