import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { DatabaseModule } from '../database';
import { OutsideController } from './outside.controller';
import { OutsideReads } from './outside-reads';
import { OutsideService } from './outside.service';

@Module({
  imports: [DatabaseModule, AuthModule],
  controllers: [OutsideController],
  providers: [OutsideService, OutsideReads],
  exports: [OutsideReads],
})
export class OutsideModule {}
