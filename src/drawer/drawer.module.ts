import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { ClosesModule } from '../closes/closes.module';
import { DatabaseModule } from '../database';
import { OutsideModule } from '../outside/outside.module';
import { DrawerController } from './drawer.controller';
import { DrawerService } from './drawer.service';

@Module({
  imports: [DatabaseModule, AuthModule, ClosesModule, OutsideModule],
  controllers: [DrawerController],
  providers: [DrawerService],
  exports: [DrawerService],
})
export class DrawerModule {}
