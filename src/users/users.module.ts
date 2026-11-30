import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { DatabaseModule } from '../database';
import { OperatorsController } from './operators.controller';
import { UsersService } from './users.service';

@Module({
  imports: [DatabaseModule, AuthModule],
  controllers: [OperatorsController],
  providers: [UsersService],
  exports: [UsersService],
})
export class UsersModule {}
