import { Body, Controller, Get, Patch, UseGuards } from '@nestjs/common';
import { role, type ShopSettings } from '../contract';
import { AuthGuard } from '../auth/auth.guard';
import { CurrentSession, Operational, Roles } from '../common/decorators';
import { forbidden } from '../common/app-error';
import type { SessionState } from '../common/session';
import { UpdateShopSettingsDto } from './dto';
import { ShopsService } from './shops.service';

@Controller('settings')
@UseGuards(AuthGuard)
@Operational()
@Roles(role.shop_admin)
export class SettingsController {
  constructor(private readonly shops: ShopsService) {}

  @Get()
  get(@CurrentSession() session: SessionState): Promise<ShopSettings> {
    return this.shops.settings(requireShop(session));
  }

  @Patch()
  update(
    @CurrentSession() session: SessionState,
    @Body() body: UpdateShopSettingsDto,
  ): Promise<ShopSettings> {
    ignoreClientShopId(body.shopId);
    return this.shops.updateFloat(requireShop(session), body.openingFloat);
  }
}

function requireShop(session: SessionState): string {
  if (!session.shopId) {
    throw forbidden();
  }
  return session.shopId;
}

function ignoreClientShopId(shopId: string | undefined): void {
  // Opening float is saved on the session shop.
  void shopId;
}
