import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { DatabaseModule } from '../database';
import { MechanicsModule } from '../mechanics';
import { OutsideModule } from '../outside/outside.module';
import { CLOSE_PORT } from '../payments/close-port';
import { ClosesController } from './closes.controller';
import { ClosesService } from './closes.service';

@Module({
  imports: [DatabaseModule, AuthModule, MechanicsModule, OutsideModule],
  controllers: [ClosesController],
  providers: [
    ClosesService,
    { provide: CLOSE_PORT, useExisting: ClosesService },
  ],
  exports: [ClosesService, CLOSE_PORT],
})
export class ClosesModule {}
