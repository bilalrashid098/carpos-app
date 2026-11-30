import { Inject, Injectable } from '@nestjs/common';
import { getModelToken } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import {
  shopStatus,
  type RentPlan,
  type Shop as ShopResponse,
  type ShopListItem,
  type ShopSettings,
  type ShopStatus,
} from '../contract';
import { AuditService } from '../audit/audit.service';
import { Shop, type ShopDocument } from '../database';
import { AppError, notFound } from '../common/app-error';
import { idOf } from '../common/doc-id';
import { normalizeShopCode } from '../common/shop-code';
import {
  paidThroughFor,
  settleShopStatus,
  statusAfterReactivate,
  TRIAL_MS,
} from '../common/shop-status';
import type { CreateShopDto, UpdateShopDto } from './dto';

@Injectable()
export class ShopsService {
  constructor(
    @Inject(getModelToken(Shop.name))
    private readonly shops: Model<Shop>,
    private readonly audit: AuditService,
  ) {}

  async create(body: CreateShopDto): Promise<ShopResponse> {
    const now = new Date();
    try {
      const shop = await this.shops.create({
        name: body.name.trim(),
        city: body.city.trim(),
        code: normalizeShopCode(body.code),
        status: shopStatus.trial,
        trialEndsAt: new Date(now.getTime() + TRIAL_MS),
        paidThrough: null,
        rentPlan: null,
        openingFloat: 0,
        lastSaleAt: null,
      });
      return toShop(shop);
    } catch (error) {
      throw mappedDuplicate(error);
    }
  }

  async list(): Promise<ShopListItem[]> {
    const shops = await this.shops.find().sort({ name: 1 });
    const items: ShopListItem[] = [];
    for (const shop of shops) {
      items.push(toListItem(await this.settleDoc(shop)));
    }
    return items;
  }

  async get(id: string): Promise<ShopResponse> {
    const shop = await this.settleById(id);
    return toShop(shop);
  }

  async update(
    id: string,
    actorId: string,
    body: UpdateShopDto,
  ): Promise<ShopResponse> {
    const shop = await this.requireShop(id);
    if (body.name !== undefined) {
      shop.name = body.name.trim();
    }
    if (body.city !== undefined) {
      shop.city = body.city.trim();
    }
    const previousCode = shop.code;
    if (body.code !== undefined) {
      shop.code = normalizeShopCode(body.code);
    }
    try {
      await shop.save();
    } catch (error) {
      throw mappedDuplicate(error);
    }
    if (shop.code !== previousCode) {
      await this.audit.record({
        actorId,
        shopId: idOf(shop),
        action: 'shop.code',
        entity: 'Shop',
        entityId: idOf(shop),
        meta: { from: previousCode, to: shop.code },
      });
    }
    return toShop(shop);
  }

  async suspend(id: string): Promise<ShopResponse> {
    const shop = await this.requireShop(id);
    shop.status = shopStatus.suspended;
    await shop.save();
    return toShop(shop);
  }

  async reactivate(id: string): Promise<ShopResponse> {
    const shop = await this.requireShop(id);
    const status = knownStatus(shop.status);
    if (status !== shopStatus.suspended) {
      throw new AppError(409, null, 'Shop is not suspended');
    }
    shop.status = statusAfterReactivate(
      { trialEndsAt: shop.trialEndsAt, paidThrough: shop.paidThrough },
      new Date(),
    );
    await shop.save();
    return toShop(shop);
  }

  async markPaid(id: string, plan: RentPlan): Promise<ShopResponse> {
    const shop = await this.requireShop(id);
    const now = new Date();
    shop.status = shopStatus.active;
    shop.rentPlan = plan;
    shop.paidThrough = paidThroughFor(plan, now);
    await shop.save();
    return toShop(shop);
  }

  async markOverdue(id: string): Promise<ShopResponse> {
    const shop = await this.requireShop(id);
    const status = knownStatus(shop.status);
    const next = settleShopStatus(
      {
        status,
        trialEndsAt: shop.trialEndsAt,
        paidThrough: shop.paidThrough,
      },
      new Date(),
    );
    if (next !== shop.status) {
      shop.status = next;
      await shop.save();
    }
    return toShop(shop);
  }

  async settings(shopId: string): Promise<ShopSettings> {
    const shop = await this.settleById(shopId);
    return { code: shop.code, openingFloat: shop.openingFloat };
  }

  async updateFloat(
    shopId: string,
    openingFloat: number,
  ): Promise<ShopSettings> {
    const shop = await this.settleById(shopId);
    const status = knownStatus(shop.status);
    if (status === shopStatus.suspended) {
      throw new AppError(403, 'SHOP_SUSPENDED');
    }
    shop.openingFloat = openingFloat;
    await shop.save();
    return { code: shop.code, openingFloat: shop.openingFloat };
  }

  private async settleById(id: string): Promise<ShopDocument> {
    return this.settleDoc(await this.requireShop(id));
  }

  private async settleDoc(shop: ShopDocument): Promise<ShopDocument> {
    const next = settleShopStatus(
      {
        status: knownStatus(shop.status),
        trialEndsAt: shop.trialEndsAt,
        paidThrough: shop.paidThrough,
      },
      new Date(),
    );
    if (next !== shop.status) {
      shop.status = next;
      await shop.save();
    }
    return shop;
  }

  private async requireShop(id: string): Promise<ShopDocument> {
    if (!Types.ObjectId.isValid(id)) {
      throw notFound();
    }
    const shop = await this.shops.findById(id);
    if (!shop) {
      throw notFound();
    }
    return shop;
  }
}

function knownStatus(value: string): ShopStatus {
  if (
    value === shopStatus.trial ||
    value === shopStatus.active ||
    value === shopStatus.past_due ||
    value === shopStatus.suspended
  ) {
    return value;
  }
  throw new Error('Shop status is not a known value');
}

function toShop(shop: ShopDocument): ShopResponse {
  return {
    id: idOf(shop),
    name: shop.name,
    city: shop.city,
    code: shop.code,
    status: knownStatus(shop.status),
    trialEndsAt: shop.trialEndsAt.toISOString(),
    paidThrough: shop.paidThrough,
    rentPlan:
      shop.rentPlan === 'monthly' ||
      shop.rentPlan === 'yearly' ||
      shop.rentPlan === 'intro'
        ? shop.rentPlan
        : null,
    openingFloat: shop.openingFloat,
    lastSaleAt: shop.lastSaleAt ? shop.lastSaleAt.toISOString() : null,
  };
}

function toListItem(shop: ShopDocument): ShopListItem {
  return {
    id: idOf(shop),
    name: shop.name,
    city: shop.city,
    status: knownStatus(shop.status),
    lastSaleAt: shop.lastSaleAt ? shop.lastSaleAt.toISOString() : null,
  };
}

function mappedDuplicate(error: unknown): unknown {
  if (isDuplicateKey(error)) {
    return new AppError(409, null, 'Shop code is already in use');
  }
  return error;
}

function isDuplicateKey(error: unknown): boolean {
  if (typeof error !== 'object' || error === null || !('code' in error)) {
    return false;
  }
  const code: unknown = error.code;
  return code === 11000;
}
