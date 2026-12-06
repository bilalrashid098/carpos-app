import { Body, Controller, Get, Post, UseGuards } from '@nestjs/common';
import type { DrawerView } from '../contract';
import { AuthGuard } from '../auth/auth.guard';
import { forbidden } from '../common/app-error';
import {
  CurrentSession,
  Operational,
  ShopPermission,
} from '../common/decorators';
import type { SessionState } from '../common/session';
import { CountDrawerDto } from './dto';
import { DrawerService } from './drawer.service';

@Controller('drawer')
@UseGuards(AuthGuard)
@Operational()
@ShopPermission('Count the drawer and lock the day')
export class DrawerController {
  constructor(private readonly drawer: DrawerService) {}

  @Get()
  view(@CurrentSession() session: SessionState): Promise<DrawerView> {
    return this.drawer.view(requireShop(session));
  }

  @Post()
  count(
    @CurrentSession() session: SessionState,
    @Body() body: CountDrawerDto,
  ): Promise<DrawerView> {
    ignoreClientShopId(body.shopId);
    return this.drawer.count(requireShop(session), session.userId, body);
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
