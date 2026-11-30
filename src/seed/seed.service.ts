import { Inject, Injectable } from '@nestjs/common';
import { getModelToken } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { idOf } from '../common/doc-id';
import { normalizeShopCode } from '../common/shop-code';
import { role, type OperatorProduct, type Product } from '../contract';
import { Shop, User } from '../database';
import { MechanicsService } from '../mechanics';
import { ProductsService } from '../products/products.service';
import { ShopsService } from '../shops/shops.service';
import { StockService } from '../stock/stock.service';
import { UsersService } from '../users/users.service';
import { demoProducts, demoShop, type DemoProduct } from './demo';

/**
 * One demo shop. A second run finds the shop code and the parts and does not
 * insert them again. It does not open or pay the Rashid day.
 */
@Injectable()
export class SeedService {
  constructor(
    @Inject(getModelToken(Shop.name))
    private readonly shops: Model<Shop>,
    @Inject(getModelToken(User.name))
    private readonly users: Model<User>,
    private readonly shopService: ShopsService,
    private readonly userService: UsersService,
    private readonly mechanics: MechanicsService,
    private readonly products: ProductsService,
    private readonly stock: StockService,
  ) {}

  async seed(): Promise<void> {
    const shopId = await this.ensureShop();
    await this.ensureAdmin(shopId);
    await this.ensureOperator(shopId);
    await this.ensureMechanic(shopId);
    for (const product of demoProducts) {
      await this.ensureProduct(shopId, product);
    }
  }

  private async ensureShop(): Promise<string> {
    const code = normalizeShopCode(demoShop.code);
    const existing = await this.shops.findOne({ code });
    if (existing) {
      return idOf(existing);
    }
    const created = await this.shopService.create({
      name: demoShop.name,
      city: demoShop.city,
      code,
    });
    await this.shopService.updateFloat(created.id, demoShop.openingFloat);
    return created.id;
  }

  private async ensureAdmin(shopId: string): Promise<void> {
    const existing = await this.users.findOne({
      shopId,
      role: role.shop_admin,
      active: true,
    });
    if (existing) {
      return;
    }
    await this.userService.createShopAdmin(shopId, {
      name: demoShop.adminName,
      email: demoShop.adminEmail,
      password: demoShop.adminPassword,
    });
  }

  private async ensureOperator(shopId: string): Promise<void> {
    const operators = await this.userService.listOperators(shopId);
    if (operators.some((operator) => operator.name === demoShop.operatorName)) {
      return;
    }
    await this.userService.createOperator(shopId, {
      name: demoShop.operatorName,
      pin: demoShop.operatorPin,
    });
  }

  private async ensureMechanic(shopId: string): Promise<void> {
    const mechanics = await this.mechanics.list(shopId);
    if (mechanics.some((mechanic) => mechanic.name === demoShop.mechanicName)) {
      return;
    }
    await this.mechanics.create(shopId, {
      name: demoShop.mechanicName,
      shopShareBps: demoShop.shopShareBps,
    });
  }

  private async ensureProduct(
    shopId: string,
    item: DemoProduct,
  ): Promise<void> {
    const rows = await this.products.search(
      shopId,
      { q: item.name },
      role.shop_admin,
    );
    if (rows.some((row) => isCatalogProduct(row) && row.name === item.name)) {
      return;
    }
    const created = await this.products.create(shopId, {
      name: item.name,
      catalogPrice: item.catalogPrice,
      unit: item.unit,
    });
    await this.stock.receive(shopId, {
      productId: created.id,
      qty: item.qty,
      unitCost: item.cost,
    });
  }
}

function isCatalogProduct(row: Product | OperatorProduct): row is Product {
  return 'cost' in row;
}
