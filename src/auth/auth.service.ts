import { Inject, Injectable } from '@nestjs/common';
import { getModelToken } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { role } from '../contract';
import { phoneCanonical, InvalidPhoneError } from '../canonical';
import { Shop } from '../database';
import { User, type UserDocument } from '../database';
import { AppError, unauthorized } from '../common/app-error';
import { verifyPin, verifySecret } from '../common/passwords';
import { shopCodeOrNull } from '../common/shop-code';
import type { SessionState } from '../common/session';
import { SessionService } from './session.service';
import type { AdminLoginDto, OperatorLoginDto } from './dto';

@Injectable()
export class AuthService {
  constructor(
    @Inject(getModelToken(User.name))
    private readonly users: Model<User>,
    @Inject(getModelToken(Shop.name))
    private readonly shops: Model<Shop>,
    private readonly sessions: SessionService,
  ) {}

  async adminLogin(body: AdminLoginDto): Promise<SessionState> {
    const hasEmail = Boolean(body.email?.trim());
    const hasPhone = Boolean(body.phone?.trim());
    if (hasEmail === hasPhone) {
      throw new AppError(400, null, 'Send an email or a phone');
    }

    const users = hasEmail
      ? await this.users
          .find({
            email: body.email?.trim().toLowerCase(),
            role: { $in: [role.super_admin, role.shop_admin] },
            active: true,
          })
          .select('+passwordHash')
      : await this.byPhone(body.phone ?? '');

    const matched = await this.matchPassword(users, body.password);
    if (!matched) {
      throw unauthorized();
    }
    const session = await this.sessions.load(String(matched._id));
    if (!session) {
      throw unauthorized();
    }
    return session;
  }

  async operatorLogin(body: OperatorLoginDto): Promise<SessionState> {
    const code = shopCodeOrNull(body.shopCode);
    const shop = code ? await this.shops.findOne({ code }) : null;
    const operators = shop
      ? await this.users
          .find({
            shopId: shop._id,
            role: role.operator,
            active: true,
          })
          .select('+pinHash')
      : [];

    let matched: UserDocument | null = null;
    for (const operator of operators) {
      if (verifyPin(body.pin, operator.pinHash)) {
        matched = operator;
      }
    }
    if (!matched) {
      throw unauthorized();
    }
    const session = await this.sessions.load(String(matched._id));
    if (!session) {
      throw unauthorized();
    }
    return session;
  }

  private async byPhone(phone: string): Promise<UserDocument[]> {
    let canonical: string;
    try {
      canonical = phoneCanonical(phone);
    } catch (error) {
      if (error instanceof InvalidPhoneError) {
        return [];
      }
      throw error;
    }
    return this.users
      .find({
        phone: canonical,
        role: { $in: [role.super_admin, role.shop_admin] },
        active: true,
      })
      .select('+passwordHash');
  }

  private async matchPassword(
    users: UserDocument[],
    password: string,
  ): Promise<UserDocument | null> {
    let matched: UserDocument | null = null;
    for (const user of users) {
      if (await verifySecret(password, user.passwordHash)) {
        matched = user;
      }
    }
    return matched;
  }
}
