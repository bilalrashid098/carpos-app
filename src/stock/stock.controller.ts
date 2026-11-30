import { Body, Controller, Post, UseGuards } from '@nestjs/common';
import type { StockInResult } from '../contract';
import { AuthGuard } from '../auth/auth.guard';
import {
  CurrentSession,
  Operational,
  ShopPermission,
} from '../common/decorators';
import { forbidden } from '../common/app-error';
import type { SessionState } from '../common/session';
import { StockInDto } from './dto';
import { StockService } from './stock.service';

@Controller('stock-ins')
@UseGuards(AuthGuard)
@Operational()
@ShopPermission('Products, cost, barcode, stock-in')
export class StockController {
  constructor(private readonly stock: StockService) {}

  @Post()
  receive(
    @CurrentSession() session: SessionState,
    @Body() body: StockInDto,
  ): Promise<StockInResult> {
    ignoreClientShopId(body.shopId);
    return this.stock.receive(requireShop(session), body);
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
