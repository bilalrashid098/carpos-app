import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import type { User } from '../contract';
import { AuthGuard } from '../auth/auth.guard';
import {
  CurrentSession,
  Operational,
  ShopPermission,
} from '../common/decorators';
import { forbidden } from '../common/app-error';
import type { SessionState } from '../common/session';
import { CreateOperatorDto, SetOperatorPinDto, UpdateOperatorDto } from './dto';
import { UsersService } from './users.service';

@Controller('operators')
@UseGuards(AuthGuard)
@Operational()
@ShopPermission('Add or disable an operator')
export class OperatorsController {
  constructor(private readonly users: UsersService) {}

  @Get()
  list(@CurrentSession() session: SessionState): Promise<User[]> {
    return this.users.listOperators(requireShop(session));
  }

  @Post()
  create(
    @CurrentSession() session: SessionState,
    @Body() body: CreateOperatorDto,
  ): Promise<User> {
    ignoreClientShopId(body.shopId);
    return this.users.createOperator(requireShop(session), body);
  }

  @Patch(':id')
  update(
    @CurrentSession() session: SessionState,
    @Param('id') id: string,
    @Body() body: UpdateOperatorDto,
  ): Promise<User> {
    ignoreClientShopId(body.shopId);
    return this.users.updateOperator(requireShop(session), id, body.active);
  }

  @Post(':id/pin')
  @HttpCode(204)
  setPin(
    @CurrentSession() session: SessionState,
    @Param('id') id: string,
    @Body() body: SetOperatorPinDto,
  ): Promise<void> {
    ignoreClientShopId(body.shopId);
    return this.users.setOperatorPin(requireShop(session), id, body.pin);
  }
}

function requireShop(session: SessionState): string {
  if (!session.shopId) {
    throw forbidden();
  }
  return session.shopId;
}

function ignoreClientShopId(shopId: string | undefined): void {
  // Shop id comes from the session.
  void shopId;
}
