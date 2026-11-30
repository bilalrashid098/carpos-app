import { Inject, Injectable } from '@nestjs/common';
import { getModelToken } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import {
  role,
  shopStatus,
  type BooksBanner,
  type RentPlan,
  type Role,
  type SessionShop,
  type SessionUser,
  type ShopStatus,
} from '../contract';
import { BookAccess, type BookAccessDocument } from '../database';
import { Shop, type ShopDocument } from '../database';
import { User, type UserDocument } from '../database';
import { shopIdOf } from '../common/doc-id';
import { readSessionUserId } from '../common/session-cookie';
import type { SessionState } from '../common/session';
import { settleShopStatus } from '../common/shop-status';
import type { AuthedRequest } from '../common/decorators';

@Injectable()
export class SessionService {
  constructor(
    @Inject(getModelToken(User.name))
    private readonly users: Model<User>,
    @Inject(getModelToken(Shop.name))
    private readonly shops: Model<Shop>,
    @Inject(getModelToken(BookAccess.name))
    private readonly books: Model<BookAccess>,
  ) {}

  async fromRequest(request: AuthedRequest): Promise<SessionState | null> {
    const header = request.headers.cookie;
    const userId = readSessionUserId(
      typeof header === 'string' ? header : undefined,
    );
    if (!userId || !Types.ObjectId.isValid(userId)) {
      return null;
    }
    return this.load(userId);
  }

  async load(userId: string): Promise<SessionState | null> {
    if (!Types.ObjectId.isValid(userId)) {
      return null;
    }
    const user = await this.users.findById(userId);
    if (!user || !user.active) {
      return null;
    }

    const userRole = asRole(user.role);
    if (!userRole) {
      return null;
    }

    const books =
      userRole === role.super_admin ? await this.liveBooks(user) : null;
    const shopDoc =
      userRole === role.super_admin
        ? books
          ? await this.shops.findById(books.shopId)
          : null
        : user.shopId
          ? await this.shops.findById(user.shopId)
          : null;

    if (userRole !== role.super_admin && !shopDoc) {
      return null;
    }

    const shop = shopDoc ? await this.settledShop(shopDoc) : null;
    const banner: BooksBanner | null =
      books && shop
        ? {
            shopId: shop.id,
            shopName: shop.name,
            expiresAt: books.expiresAt.toISOString(),
          }
        : null;

    const sessionUser: SessionUser = {
      id: String(user._id),
      name: user.name,
      email: user.email,
      phone: user.phone,
    };

    return {
      userId: sessionUser.id,
      role: userRole,
      shopId: shop?.id ?? shopIdOf(user.shopId),
      user: sessionUser,
      shop,
      books: banner,
    };
  }

  private async liveBooks(
    user: UserDocument,
  ): Promise<BookAccessDocument | null> {
    return this.books.findOne({
      superAdminId: user._id,
      endedAt: null,
      expiresAt: { $gt: new Date() },
    });
  }

  private async settledShop(shop: ShopDocument): Promise<SessionShop> {
    const status = asStatus(shop.status);
    if (!status) {
      throw new Error('Shop status is not a known value');
    }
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
    return toSessionShop(shop);
  }
}

export function toSessionShop(shop: ShopDocument): SessionShop {
  const status = asStatus(shop.status);
  if (!status) {
    throw new Error('Shop status is not a known value');
  }
  return {
    id: String(shop._id),
    name: shop.name,
    city: shop.city,
    code: shop.code,
    status,
    trialEndsAt: shop.trialEndsAt.toISOString(),
    paidThrough: shop.paidThrough,
    rentPlan: asRentPlan(shop.rentPlan),
    openingFloat: shop.openingFloat,
  };
}

function asRole(value: string): Role | null {
  if (
    value === role.super_admin ||
    value === role.shop_admin ||
    value === role.operator
  ) {
    return value;
  }
  return null;
}

function asStatus(value: string): ShopStatus | null {
  if (
    value === shopStatus.trial ||
    value === shopStatus.active ||
    value === shopStatus.past_due ||
    value === shopStatus.suspended
  ) {
    return value;
  }
  return null;
}

function asRentPlan(value: string | null): RentPlan | null {
  if (value === 'monthly' || value === 'yearly' || value === 'intro') {
    return value;
  }
  return null;
}
