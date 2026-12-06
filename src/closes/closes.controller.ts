import {
  Body,
  Controller,
  Get,
  Param,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import { karachiDay } from '../canonical';
import { AuthGuard } from '../auth/auth.guard';
import { forbidden } from '../common/app-error';
import {
  CurrentSession,
  Operational,
  ShopPermission,
} from '../common/decorators';
import type { SessionState } from '../common/session';
import {
  mayPerform,
  type LabourClose,
  type LabourCloseListItem,
} from '../contract';
import { CloseDayQueryDto, SaveLabourCloseDto } from './dto';
import { ClosesService } from './closes.service';

@Controller('closes')
@UseGuards(AuthGuard)
@Operational()
@ShopPermission('Change the pocket and close the labour')
export class ClosesController {
  constructor(private readonly closes: ClosesService) {}

  @Get()
  list(
    @CurrentSession() session: SessionState,
    @Query() query: CloseDayQueryDto,
  ): Promise<LabourCloseListItem[]> {
    return this.closes.listForDay(requireShop(session), dayOf(query));
  }

  @Get(':mechanicId')
  read(
    @CurrentSession() session: SessionState,
    @Param('mechanicId') mechanicId: string,
    @Query() query: CloseDayQueryDto,
  ): Promise<LabourClose> {
    return this.closes.read(requireShop(session), mechanicId, dayOf(query));
  }

  @Put(':mechanicId')
  save(
    @CurrentSession() session: SessionState,
    @Param('mechanicId') mechanicId: string,
    @Query() query: CloseDayQueryDto,
    @Body() body: SaveLabourCloseDto,
  ): Promise<LabourClose> {
    ignoreClientShopId(body.shopId);
    if (
      body.overrideBps !== undefined &&
      !mayPerform(session.role, "Change today's percent before closing")
    ) {
      throw forbidden();
    }
    return this.closes.save(
      requireShop(session),
      mechanicId,
      dayOf(query),
      body,
    );
  }
}

function dayOf(query: CloseDayQueryDto): string {
  return query.day ?? karachiDay(new Date());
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
