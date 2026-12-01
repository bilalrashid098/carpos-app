import { Module, forwardRef } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module';
import { AuthModule } from '../auth/auth.module';
import { ClosesModule } from '../closes/closes.module';
import { CustomersModule } from '../customers/customers.module';
import { DatabaseModule } from '../database';
import { NoopClosePort } from './close-port';
import { PaymentsController } from './payments.controller';
import { PaymentsService } from './payments.service';

@Module({
  imports: [
    DatabaseModule,
    AuthModule,
    AuditModule,
    CustomersModule,
    forwardRef(() => ClosesModule),
  ],
  controllers: [PaymentsController],
  providers: [PaymentsService, NoopClosePort],
  exports: [PaymentsService],
})
export class PaymentsModule {}
