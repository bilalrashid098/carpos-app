import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { ClosesModule } from '../closes/closes.module';
import { DatabaseModule } from '../database';
import { MechanicsModule } from '../mechanics';
import { StockModule } from '../stock/stock.module';
import { ReturnsController } from './returns.controller';
import { ReturnsService } from './returns.service';

@Module({
  imports: [
    DatabaseModule,
    AuthModule,
    ClosesModule,
    MechanicsModule,
    StockModule,
  ],
  controllers: [ReturnsController],
  providers: [ReturnsService],
  exports: [ReturnsService],
})
export class ReturnsModule {}
