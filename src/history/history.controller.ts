import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import type { AdminHistoryRow, OperatorHistoryRow } from '../contract';
import { AuthGuard } from '../auth/auth.guard';
import { forbidden } from '../common/app-error';
import {
  CurrentSession,
  Operational,
  ShopPermission,
} from '../common/decorators';
import type { SessionState } from '../common/session';
import { HistoryQueryDto } from './dto';
import { HistoryService } from './history.service';

@Controller('history')
@UseGuards(AuthGuard)
@Operational()
@ShopPermission('Take payment, lookup phone or plate')
export class HistoryController {
  constructor(private readonly history: HistoryService) {}

  @Get()
  search(
    @CurrentSession() session: SessionState,
    @Query() query: HistoryQueryDto,
  ): Promise<OperatorHistoryRow[] | AdminHistoryRow[]> {
    return this.history.search(requireShop(session), session.role, query);
  }
}

function requireShop(session: SessionState): string {
  if (!session.shopId) {
    throw forbidden();
  }
  return session.shopId;
}
