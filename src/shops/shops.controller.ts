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
import type { Shop, ShopListItem, User } from '../contract';
import { AuthGuard } from '../auth/auth.guard';
import { CurrentSession, ShopPermission } from '../common/decorators';
import type { SessionState } from '../common/session';
import { CreateShopAdminDto } from '../users/dto';
import { UsersService } from '../users/users.service';
import { CreateShopDto, MarkPaidDto, UpdateShopDto } from './dto';
import { ShopsService } from './shops.service';

@Controller('shops')
@UseGuards(AuthGuard)
export class ShopsController {
  constructor(
    private readonly shops: ShopsService,
    private readonly users: UsersService,
  ) {}

  @Post()
  @ShopPermission('Create or suspend a shop')
  create(@Body() body: CreateShopDto): Promise<Shop> {
    ignoreClientShopId(body.shopId);
    return this.shops.create(body);
  }

  @Get()
  @ShopPermission('Create or suspend a shop')
  list(): Promise<ShopListItem[]> {
    return this.shops.list();
  }

  @Get(':id')
  @ShopPermission('Create or suspend a shop')
  get(@Param('id') id: string): Promise<Shop> {
    return this.shops.get(id);
  }

  @Patch(':id')
  @ShopPermission('Create or suspend a shop')
  update(
    @Param('id') id: string,
    @Body() body: UpdateShopDto,
    @CurrentSession() session: SessionState,
  ): Promise<Shop> {
    ignoreClientShopId(body.shopId);
    return this.shops.update(id, session.userId, body);
  }

  @Post(':id/suspend')
  @ShopPermission('Create or suspend a shop')
  @HttpCode(200)
  suspend(@Param('id') id: string): Promise<Shop> {
    return this.shops.suspend(id);
  }

  @Post(':id/reactivate')
  @ShopPermission('Create or suspend a shop')
  @HttpCode(200)
  reactivate(@Param('id') id: string): Promise<Shop> {
    return this.shops.reactivate(id);
  }

  @Post(':id/mark-paid')
  @ShopPermission('Create or suspend a shop')
  @HttpCode(200)
  markPaid(@Param('id') id: string, @Body() body: MarkPaidDto): Promise<Shop> {
    return this.shops.markPaid(id, body.rentPlan);
  }

  @Post(':id/mark-overdue')
  @ShopPermission('Create or suspend a shop')
  @HttpCode(200)
  markOverdue(@Param('id') id: string): Promise<Shop> {
    return this.shops.markOverdue(id);
  }

  @Post(':id/admins')
  @ShopPermission('Create the first shop admin')
  createAdmin(
    @Param('id') id: string,
    @Body() body: CreateShopAdminDto,
  ): Promise<User> {
    ignoreClientShopId(body.shopId);
    return this.users.createShopAdmin(id, body);
  }
}

function ignoreClientShopId(shopId: string | undefined): void {
  // The body shop id is not the shop this request acts on.
  void shopId;
}
