import { Body, Controller, Post, UseGuards } from '@nestjs/common';
import type { ReturnRecord, VoidResult } from '../contract';
import { AuthGuard } from '../auth/auth.guard';
import { forbidden } from '../common/app-error';
import {
  CurrentSession,
  Operational,
  ShopPermission,
} from '../common/decorators';
import type { SessionState } from '../common/session';
import { CreateReturnDto, CreateVoidDto } from './dto';
import { ReturnsService } from './returns.service';

@Controller()
@UseGuards(AuthGuard)
@Operational()
export class ReturnsController {
  constructor(private readonly returns: ReturnsService) {}

  @Post('returns')
  @ShopPermission('Return a part from today')
  createReturn(
    @CurrentSession() session: SessionState,
    @Body() body: CreateReturnDto,
  ): Promise<ReturnRecord> {
    ignoreClientShopId(body.shopId);
    return this.returns.createReturn(
      requireShop(session),
      session.userId,
      session.role,
      body,
    );
  }

  @Post('voids')
  @ShopPermission('Sell below cost, or void a bill')
  voidJob(
    @CurrentSession() session: SessionState,
    @Body() body: CreateVoidDto,
  ): Promise<VoidResult> {
    ignoreClientShopId(body.shopId);
    return this.returns.voidJob(requireShop(session), session.userId, body);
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
