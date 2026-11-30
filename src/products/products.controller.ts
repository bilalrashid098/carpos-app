import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import type { BarcodeLabel, OperatorProduct, Product } from '../contract';
import { AuthGuard } from '../auth/auth.guard';
import {
  CurrentSession,
  Operational,
  ShopPermission,
} from '../common/decorators';
import { forbidden } from '../common/app-error';
import type { SessionState } from '../common/session';
import { CreateProductDto, ProductSearchDto, UpdateProductDto } from './dto';
import { ProductsService } from './products.service';

@Controller('products')
@UseGuards(AuthGuard)
@Operational()
export class ProductsController {
  constructor(private readonly products: ProductsService) {}

  @Get()
  @ShopPermission('See quantity on hand')
  search(
    @CurrentSession() session: SessionState,
    @Query() query: ProductSearchDto,
  ): Promise<Product[] | OperatorProduct[]> {
    return this.products.search(requireShop(session), query, session.role);
  }

  @Post()
  @ShopPermission('Products, cost, barcode, stock-in')
  create(
    @CurrentSession() session: SessionState,
    @Body() body: CreateProductDto,
  ): Promise<Product> {
    ignoreClientShopId(body.shopId);
    return this.products.create(requireShop(session), body);
  }

  @Patch(':id')
  @ShopPermission('Products, cost, barcode, stock-in')
  update(
    @CurrentSession() session: SessionState,
    @Param('id') id: string,
    @Body() body: UpdateProductDto,
  ): Promise<Product> {
    ignoreClientShopId(body.shopId);
    return this.products.update(requireShop(session), id, body);
  }

  @Get(':id/label')
  @ShopPermission('Products, cost, barcode, stock-in')
  label(
    @CurrentSession() session: SessionState,
    @Param('id') id: string,
  ): Promise<BarcodeLabel> {
    return this.products.label(requireShop(session), id);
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
