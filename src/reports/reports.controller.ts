import { Controller, Get, UseGuards } from '@nestjs/common';
import type { TodayReport } from '../contract';
import { AuthGuard } from '../auth/auth.guard';
import { forbidden } from '../common/app-error';
import {
  CurrentSession,
  Operational,
  ShopPermission,
} from '../common/decorators';
import type { SessionState } from '../common/session';
import { ReportsService } from './reports.service';

@Controller('reports')
@UseGuards(AuthGuard)
@Operational()
@ShopPermission('See parts profit and shop share')
export class ReportsController {
  constructor(private readonly reports: ReportsService) {}

  @Get('today')
  today(@CurrentSession() session: SessionState): Promise<TodayReport> {
    return this.reports.today(requireShop(session));
  }
}

function requireShop(session: SessionState): string {
  if (!session.shopId) {
    throw forbidden();
  }
  return session.shopId;
}
