import { Inject, Injectable } from '@nestjs/common';
import { getModelToken } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { InvalidPhoneError, phoneCanonical } from '../canonical';
import { role, type User as UserResponse } from '../contract';
import { Shop, type ShopDocument } from '../database';
import { User, type UserDocument } from '../database';
import { AppError, notFound } from '../common/app-error';
import { shopIdOf } from '../common/doc-id';
import { hashPin, hashSecret } from '../common/passwords';
import { assertCanWrite, settleShopStatus } from '../common/shop-status';
import type { CreateOperatorDto, CreateShopAdminDto } from './dto';

const LOGIN_CAP = 3;

@Injectable()
export class UsersService {
  constructor(
    @Inject(getModelToken(User.name))
    private readonly users: Model<User>,
    @Inject(getModelToken(Shop.name))
    private readonly shops: Model<Shop>,
  ) {}

  async createShopAdmin(
    shopId: string,
    body: CreateShopAdminDto,
  ): Promise<UserResponse> {
    await this.requireShop(shopId);
    await this.assertNoActiveAdmin(shopId);
    await this.assertSeat(shopId);
    const identity = this.identity(body.email, body.phone);
    const created = await this.users.create({
      shopId,
      role: role.shop_admin,
      name: body.name.trim(),
      email: identity.email,
      phone: identity.phone,
      passwordHash: await hashSecret(body.password),
      pinHash: null,
      active: true,
    });
    return toUser(created);
  }

  async listOperators(shopId: string): Promise<UserResponse[]> {
    const rows = await this.users
      .find({ shopId: objectId(shopId), role: role.operator })
      .sort({ name: 1 });
    return rows.map((row) => toUser(row));
  }

  async createOperator(
    shopId: string,
    body: CreateOperatorDto,
  ): Promise<UserResponse> {
    await this.requireWritableShop(shopId);
    await this.assertSeat(shopId);
    await this.assertPinFree(shopId, body.pin);
    const created = await this.users.create({
      shopId,
      role: role.operator,
      name: body.name.trim(),
      email: null,
      phone: null,
      passwordHash: null,
      pinHash: hashPin(body.pin),
      active: true,
    });
    return toUser(created);
  }

  async setOperatorPin(
    shopId: string,
    operatorId: string,
    pin: string,
  ): Promise<void> {
    await this.requireWritableShop(shopId);
    const operator = await this.requireOperator(shopId, operatorId);
    await this.assertPinFree(shopId, pin, String(operator._id));
    await this.users.updateOne(
      { _id: operator._id },
      { $set: { pinHash: hashPin(pin) } },
    );
  }

  async updateOperator(
    shopId: string,
    operatorId: string,
    active: boolean,
  ): Promise<UserResponse> {
    await this.requireWritableShop(shopId);
    const operator = await this.requireOperator(shopId, operatorId);
    if (active && !operator.active) {
      await this.assertStoredPinFree(shopId, operator);
      await this.assertSeat(shopId);
    }
    operator.active = active;
    await operator.save();
    return toUser(operator);
  }

  private async requireShop(shopId: string): Promise<ShopDocument> {
    if (!Types.ObjectId.isValid(shopId)) {
      throw notFound();
    }
    const shop = await this.shops.findById(shopId);
    if (!shop) {
      throw notFound();
    }
    return shop;
  }

  private async requireWritableShop(shopId: string): Promise<void> {
    const shop = await this.requireShop(shopId);
    const status = shop.status;
    if (
      status !== 'trial' &&
      status !== 'active' &&
      status !== 'past_due' &&
      status !== 'suspended'
    ) {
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
    assertCanWrite({ status: next });
  }

  private async assertNoActiveAdmin(shopId: string): Promise<void> {
    const existing = await this.users.findOne({
      shopId: objectId(shopId),
      role: role.shop_admin,
      active: true,
    });
    if (existing) {
      throw new AppError(409, null, 'Shop admin already exists');
    }
  }

  private async assertSeat(shopId: string): Promise<void> {
    const active = await this.users.countDocuments({
      shopId: objectId(shopId),
      active: true,
      role: { $in: [role.shop_admin, role.operator] },
    });
    if (active >= LOGIN_CAP) {
      throw new AppError(409, 'LOGIN_LIMIT');
    }
  }

  private async assertPinFree(
    shopId: string,
    pin: string,
    exceptId?: string,
  ): Promise<void> {
    const taken = await this.users
      .findOne({
        shopId: objectId(shopId),
        role: role.operator,
        active: true,
        pinHash: hashPin(pin),
        ...(exceptId ? { _id: { $ne: exceptId } } : {}),
      })
      .select('+pinHash');
    if (taken) {
      throw new AppError(409, 'PIN_TAKEN');
    }
  }

  private async assertStoredPinFree(
    shopId: string,
    operator: UserDocument,
  ): Promise<void> {
    const stored = await this.users.findById(operator._id).select('+pinHash');
    if (!stored?.pinHash) {
      return;
    }
    const taken = await this.users.findOne({
      shopId: objectId(shopId),
      role: role.operator,
      active: true,
      pinHash: stored.pinHash,
      _id: { $ne: operator._id },
    });
    if (taken) {
      throw new AppError(409, 'PIN_TAKEN');
    }
  }

  private async requireOperator(
    shopId: string,
    operatorId: string,
  ): Promise<UserDocument> {
    if (!Types.ObjectId.isValid(operatorId)) {
      throw notFound();
    }
    const operator = await this.users.findOne({
      _id: operatorId,
      shopId: objectId(shopId),
      role: role.operator,
    });
    if (!operator) {
      throw notFound();
    }
    return operator;
  }

  private identity(
    email: string | undefined,
    phone: string | undefined,
  ): { email: string | null; phone: string | null } {
    const trimmedEmail = email?.trim() ?? '';
    const trimmedPhone = phone?.trim() ?? '';
    if (!trimmedEmail && !trimmedPhone) {
      throw new AppError(400, null, 'Email or phone is required');
    }
    let canonical: string | null = null;
    if (trimmedPhone) {
      try {
        canonical = phoneCanonical(trimmedPhone);
      } catch (error) {
        if (error instanceof InvalidPhoneError) {
          throw new AppError(400, 'PHONE_INVALID');
        }
        throw error;
      }
    }
    return {
      email: trimmedEmail ? trimmedEmail.toLowerCase() : null,
      phone: canonical,
    };
  }
}

function objectId(id: string): Types.ObjectId {
  return new Types.ObjectId(id);
}

function toUser(doc: UserDocument): UserResponse {
  const userRole = doc.role;
  if (
    userRole !== role.super_admin &&
    userRole !== role.shop_admin &&
    userRole !== role.operator
  ) {
    throw new Error('User role is not a known value');
  }
  return {
    id: String(doc._id),
    shopId: shopIdOf(doc.shopId),
    role: userRole,
    name: doc.name,
    email: doc.email,
    phone: doc.phone,
    active: doc.active,
  };
}
