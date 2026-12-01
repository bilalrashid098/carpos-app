import {
  Body,
  Controller,
  Param,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { role, type LabourCorrection, type PaymentResult } from '../contract';
import { AuthGuard } from '../auth/auth.guard';
import { forbidden } from '../common/app-error';
import {
  BillWrite,
  CurrentSession,
  Operational,
  Roles,
  ShopPermission,
} from '../common/decorators';
import type { SessionState } from '../common/session';
import { CorrectLabourDto, CorrectLinePriceDto, PayJobDto } from './dto';
import { PaymentsService } from './payments.service';

@Controller('jobs')
@UseGuards(AuthGuard)
@Operational()
@ShopPermission('Take payment, lookup phone or plate')
export class PaymentsController {
  constructor(private readonly payments: PaymentsService) {}

  @Post(':id/payment')
  @BillWrite()
  pay(
    @CurrentSession() session: SessionState,
    @Param('id') id: string,
    @Body() body: PayJobDto,
  ): Promise<PaymentResult> {
    ignoreClientShopId(body.shopId);
    return this.payments.pay(requireShop(session), id, body);
  }

  @Patch(':id/labour')
  @Roles(role.shop_admin)
  correctLabour(
    @CurrentSession() session: SessionState,
    @Param('id') id: string,
    @Body() body: CorrectLabourDto,
  ): Promise<LabourCorrection> {
    ignoreClientShopId(body.shopId);
    return this.payments.correctLabour(
      requireShop(session),
      id,
      session.userId,
      body,
    );
  }

  @Patch(':id/lines/:lineId/correction')
  @Roles(role.shop_admin)
  correctPrice(
    @CurrentSession() session: SessionState,
    @Param('id') id: string,
    @Param('lineId') lineId: string,
    @Body() body: CorrectLinePriceDto,
  ): Promise<LabourCorrection> {
    ignoreClientShopId(body.shopId);
    return this.payments.correctLinePrice(
      requireShop(session),
      id,
      lineId,
      session.userId,
      body,
    );
  }
}

function requireShop(session: SessionState): string {
  if (!session.shopId) {
    throw forbidden();
  }
  return session.shopId;
}

function ignoreClientShopId(shopId: string | undefined): void {
  void shopId;
}
