import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import type {
  AddLineResult,
  AdminJob,
  LineUpdateResult,
  OpenJobResult,
  OpenJobSummary,
  OperatorJob,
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
import {
  AddStockLineDto,
  OpenJobDto,
  SetJobMechanicDto,
  UpdateLinePriceDto,
  UpdateLineQtyDto,
} from './dto';
import { JobsService } from './jobs.service';

@Controller('jobs')
@UseGuards(AuthGuard)
@Operational()
@ShopPermission('Open a car and add parts')
export class JobsController {
  constructor(private readonly jobs: JobsService) {}

  @Get()
  list(@CurrentSession() session: SessionState): Promise<OpenJobSummary[]> {
    return this.jobs.listOpen(requireShop(session));
  }

  @Post()
  @BillWrite()
  open(
    @CurrentSession() session: SessionState,
    @Body() body: OpenJobDto,
  ): Promise<OpenJobResult> {
    ignoreClientShopId(body.shopId);
    return this.jobs.openOrResume(requireShop(session), body);
  }

  @Get(':id')
  get(
    @CurrentSession() session: SessionState,
    @Param('id') id: string,
  ): Promise<OperatorJob | AdminJob> {
    return this.jobs.getForSession(requireShop(session), id, session.role);
  }

  @Patch(':id')
  setMechanic(
    @CurrentSession() session: SessionState,
    @Param('id') id: string,
    @Body() body: SetJobMechanicDto,
  ): Promise<OperatorJob | AdminJob> {
    ignoreClientShopId(body.shopId);
    return this.jobs.setMechanic(
      requireShop(session),
      id,
      body.mechanicId,
      session.role,
    );
  }

  @Post(':id/lines')
  @BillWrite()
  addLine(
    @CurrentSession() session: SessionState,
    @Param('id') id: string,
    @Body() body: AddStockLineDto,
  ): Promise<AddLineResult> {
    ignoreClientShopId(body.shopId);
    return this.jobs.addLine(requireShop(session), id, body);
  }

  @Patch(':id/lines/:lineId/price')
  @ShopPermission("Change this sale's price, down to cost")
  updatePrice(
    @CurrentSession() session: SessionState,
    @Param('id') id: string,
    @Param('lineId') lineId: string,
    @Body() body: UpdateLinePriceDto,
  ): Promise<LineUpdateResult> {
    ignoreClientShopId(body.shopId);
    return this.jobs.updatePrice(
      requireShop(session),
      id,
      lineId,
      session.userId,
      session.role,
      body,
    );
  }

  @Patch(':id/lines/:lineId')
  updateQty(
    @CurrentSession() session: SessionState,
    @Param('id') id: string,
    @Param('lineId') lineId: string,
    @Body() body: UpdateLineQtyDto,
  ): Promise<LineUpdateResult> {
    ignoreClientShopId(body.shopId);
    return this.jobs.updateQty(requireShop(session), id, lineId, body);
  }

  @Delete(':id/lines/:lineId')
  @HttpCode(204)
  remove(
    @CurrentSession() session: SessionState,
    @Param('id') id: string,
    @Param('lineId') lineId: string,
  ): Promise<void> {
    return this.jobs.removeLine(requireShop(session), id, lineId);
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
