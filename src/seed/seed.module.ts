import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database';
import { MechanicsModule } from '../mechanics';
import { ProductsModule } from '../products/products.module';
import { ShopsModule } from '../shops/shops.module';
import { StockModule } from '../stock/stock.module';
import { UsersModule } from '../users/users.module';
import { SeedService } from './seed.service';

@Module({
  imports: [
    DatabaseModule,
    ShopsModule,
    UsersModule,
    MechanicsModule,
    ProductsModule,
    StockModule,
  ],
  providers: [SeedService],
  exports: [SeedService],
})
export class SeedModule {}
