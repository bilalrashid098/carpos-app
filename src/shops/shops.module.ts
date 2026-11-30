import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module';
import { AuthModule } from '../auth/auth.module';
import { DatabaseModule } from '../database';
import { UsersModule } from '../users/users.module';
import { SettingsController } from './settings.controller';
import { ShopsController } from './shops.controller';
import { ShopsService } from './shops.service';

@Module({
  imports: [DatabaseModule, AuditModule, AuthModule, UsersModule],
  controllers: [ShopsController, SettingsController],
  providers: [ShopsService],
  exports: [ShopsService],
})
export class ShopsModule {}
