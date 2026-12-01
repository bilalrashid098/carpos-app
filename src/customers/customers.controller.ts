import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Query,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard } from '../auth/auth.guard';
import { forbidden, notFound } from '../common/app-error';
import {
  CurrentSession,
  Operational,
  ShopPermission,
} from '../common/decorators';
import type { SessionState } from '../common/session';
import { CustomerQueryDto, RenameCustomerDto } from './dto';
import { CustomersService, type CustomerView } from './customers.service';

@Controller('customers')
@UseGuards(AuthGuard)
@Operational()
@ShopPermission('Take payment, lookup phone or plate')
export class CustomersController {
  constructor(private readonly customers: CustomersService) {}

  @Get()
  async find(
    @CurrentSession() session: SessionState,
    @Query() query: CustomerQueryDto,
  ): Promise<CustomerView> {
    const customer = await this.customers.findByPhone(
      requireShop(session),
      query.phone,
    );
    if (!customer) {
      throw notFound();
    }
    return customer;
  }

  @Patch(':id')
  rename(
    @CurrentSession() session: SessionState,
    @Param('id') id: string,
    @Body() body: RenameCustomerDto,
  ): Promise<CustomerView> {
    ignoreClientShopId(body.shopId);
    return this.customers.rename(requireShop(session), id, body.name);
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
