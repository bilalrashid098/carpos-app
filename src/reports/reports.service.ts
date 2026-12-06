import { Injectable } from '@nestjs/common';
import { karachiDay } from '../canonical';
import type { TodayReport } from '../contract';
import { DrawerService } from '../drawer';

/** The six numbers. A counted day is the stored count, not a fresh sum. */
@Injectable()
export class ReportsService {
  constructor(private readonly drawer: DrawerService) {}

  today(shopId: string): Promise<TodayReport> {
    return this.drawer.todayReport(shopId, karachiDay(new Date()));
  }
}
