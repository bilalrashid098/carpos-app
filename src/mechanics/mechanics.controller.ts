import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard } from '../auth/auth.guard';
import { forbidden } from '../common/app-error';
import {
  CurrentSession,
  Operational,
  ShopPermission,
} from '../common/decorators';
import type { SessionState } from '../common/session';
import type { Mechanic, PermissionAction } from '../contract';
import { CreateMechanicDto, UpdateMechanicDto } from './dto';
import { MechanicsService } from './mechanics.service';

const setMechanicPercent: PermissionAction = "Set a mechanic's percent";
const openCar: PermissionAction = 'Open a car and add parts';

@Controller('mechanics')
@UseGuards(AuthGuard)
@Operational()
export class MechanicsController {
  constructor(private readonly mechanics: MechanicsService) {}

  @Get()
  @ShopPermission(openCar)
  list(
    @CurrentSession() session: SessionState,
  ): Promise<Mechanic[] | Array<Omit<Mechanic, 'shopShareBps'>>> {
    return this.mechanics.list(requireShop(session), session.role);
  }

  @Post()
  @ShopPermission(setMechanicPercent)
  create(
    @CurrentSession() session: SessionState,
    @Body() body: CreateMechanicDto,
  ): Promise<Mechanic> {
    ignoreClientShopId(body.shopId);
    return this.mechanics.create(requireShop(session), body);
  }

  @Get(':id')
  @ShopPermission(setMechanicPercent)
  find(
    @CurrentSession() session: SessionState,
    @Param('id') id: string,
  ): Promise<Mechanic> {
    return this.mechanics.findForShop(requireShop(session), id);
  }

  @Patch(':id')
  @ShopPermission(setMechanicPercent)
  update(
    @CurrentSession() session: SessionState,
    @Param('id') id: string,
    @Body() body: UpdateMechanicDto,
  ): Promise<Mechanic> {
    ignoreClientShopId(body.shopId);
    return this.mechanics.update(requireShop(session), id, body);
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
