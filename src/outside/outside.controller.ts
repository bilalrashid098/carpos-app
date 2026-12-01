import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import type {
  AdminOutsideLine,
  LastOutsideFrom,
  OperatorOutsideLine,
  OutsideLineRow,
} from '../contract';
import { AuthGuard } from '../auth/auth.guard';
import {
  BillWrite,
  CurrentSession,
  Operational,
  ShopPermission,
} from '../common/decorators';
import { forbidden } from '../common/app-error';
import type { SessionState } from '../common/session';
import { AddOutsideLineDto, OutsideLinesQueryDto } from './dto';
import { OutsideService } from './outside.service';

@Controller()
@UseGuards(AuthGuard)
@Operational()
@ShopPermission('Add an outside part, with paid and charged')
export class OutsideController {
  constructor(private readonly outside: OutsideService) {}

  @Post('jobs/:id/outside-lines')
  @BillWrite()
  add(
    @CurrentSession() session: SessionState,
    @Param('id') id: string,
    @Body() body: AddOutsideLineDto,
  ): Promise<OperatorOutsideLine | AdminOutsideLine> {
    ignoreClientShopId(body.shopId);
    return this.outside.add(requireShop(session), id, session.role, body);
  }

  @Delete('jobs/:id/outside-lines/:lineId')
  @HttpCode(204)
  remove(
    @CurrentSession() session: SessionState,
    @Param('id') id: string,
    @Param('lineId') lineId: string,
  ): Promise<void> {
    return this.outside.remove(requireShop(session), id, lineId);
  }

  @Get('outside-lines/last-from')
  lastFrom(@CurrentSession() session: SessionState): Promise<LastOutsideFrom> {
    return this.outside.lastFrom(requireShop(session));
  }

  @Get('outside-lines')
  @ShopPermission('See outside cost on a later lookup')
  weekly(
    @CurrentSession() session: SessionState,
    @Query() query: OutsideLinesQueryDto,
  ): Promise<OutsideLineRow[]> {
    return this.outside.weekly(requireShop(session), query);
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
