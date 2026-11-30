import { Module } from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import { DatabaseModule } from '../database';
import { AppErrorFilter } from '../common/app-error.filter';
import { AuthController } from './auth.controller';
import { AuthGuard } from './auth.guard';
import { AuthService } from './auth.service';
import { SessionService } from './session.service';

@Module({
  imports: [DatabaseModule],
  controllers: [AuthController],
  providers: [
    AuthService,
    SessionService,
    AuthGuard,
    { provide: APP_FILTER, useClass: AppErrorFilter },
  ],
  exports: [AuthGuard, SessionService],
})
export class AuthModule {}
