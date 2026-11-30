import { Module } from '@nestjs/common';
import { AuditModule } from './audit/audit.module';
import { AuthModule } from './auth/auth.module';
import { BooksModule } from './books/books.module';
import { ClosesModule } from './closes/closes.module';
import { ContractModule } from './contract/contract.module';
import { CustomersModule } from './customers/customers.module';
import { DatabaseModule } from './database/database.module';
import { DrawerModule } from './drawer/drawer.module';
import { HealthModule } from './health/health.module';
import { HistoryModule } from './history/history.module';
import { JobsModule } from './jobs/jobs.module';
import { MechanicsModule } from './mechanics/mechanics.module';
import { OutsideModule } from './outside/outside.module';
import { PaymentsModule } from './payments/payments.module';
import { ProductsModule } from './products/products.module';
import { ReportsModule } from './reports/reports.module';
import { ReturnsModule } from './returns/returns.module';
import { ShopsModule } from './shops/shops.module';
import { StockModule } from './stock/stock.module';
import { UsersModule } from './users/users.module';

@Module({
  imports: [
    DatabaseModule,
    ContractModule,
    AuthModule,
    ShopsModule,
    UsersModule,
    AuditModule,
    BooksModule,
    MechanicsModule,
    ProductsModule,
    StockModule,
    JobsModule,
    CustomersModule,
    PaymentsModule,
    HistoryModule,
    OutsideModule,
    ClosesModule,
    DrawerModule,
    ReturnsModule,
    ReportsModule,
    HealthModule,
  ],
})
export class AppModule {}
