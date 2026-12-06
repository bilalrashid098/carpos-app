import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { DrawerModule } from '../drawer';
import { ReportsController } from './reports.controller';
import { ReportsService } from './reports.service';

@Module({
  imports: [AuthModule, DrawerModule],
  controllers: [ReportsController],
  providers: [ReportsService],
  exports: [ReportsService],
})
export class ReportsModule {}
