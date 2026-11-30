import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import {
  mayPerform,
  role,
  type PermissionAction,
  type Role,
} from '../contract';
import { forbidden, unauthorized } from '../common/app-error';
import {
  ALLOWS_BOOKS_WRITE,
  BILL_WRITE,
  IS_PUBLIC,
  OPERATIONAL,
  PERMISSION,
  ROLES,
  SHOP_PARAM,
  type AuthedRequest,
} from '../common/decorators';
import { assertCanWrite, assertCanWriteBill } from '../common/shop-status';
import type { SessionState } from '../common/session';
import { SessionService } from './session.service';

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly sessions: SessionService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (this.flag(context, IS_PUBLIC)) {
      return true;
    }

    const request = context.switchToHttp().getRequest<AuthedRequest>();
    const session = await this.sessions.fromRequest(request);
    if (!session) {
      throw unauthorized();
    }
    request.carposSession = session;

    const read = request.method === 'GET' || request.method === 'HEAD';
    const booksLive = session.books !== null;

    if (booksLive && !read && !this.flag(context, ALLOWS_BOOKS_WRITE)) {
      throw forbidden();
    }

    const operational = this.flag(context, OPERATIONAL);
    const shopParam = this.reflector.getAllAndOverride<string>(SHOP_PARAM, [
      context.getHandler(),
      context.getClass(),
    ]);

    if (operational && session.role === role.super_admin) {
      const target = targetShop(request, shopParam, session);
      if (!booksLive || session.books?.shopId !== target) {
        throw forbidden();
      }
      if (!read) {
        throw forbidden();
      }
      return true;
    }

    if (operational && shopParam && session.shopId) {
      const requested = request.params[shopParam];
      if (typeof requested === 'string' && requested !== session.shopId) {
        throw forbidden();
      }
    }

    const permission = this.reflector.getAllAndOverride<PermissionAction>(
      PERMISSION,
      [context.getHandler(), context.getClass()],
    );
    if (permission && !mayPerform(session.role, permission)) {
      throw forbidden();
    }

    const allowed = this.reflector.getAllAndOverride<readonly Role[]>(ROLES, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (allowed && !allowed.includes(session.role)) {
      throw forbidden();
    }

    if (!read && session.shop && session.role !== role.super_admin) {
      if (this.flag(context, BILL_WRITE)) {
        assertCanWriteBill(session.shop);
      } else {
        assertCanWrite(session.shop);
      }
    }

    return true;
  }

  private flag(context: ExecutionContext, key: string): boolean {
    return (
      this.reflector.getAllAndOverride<boolean>(key, [
        context.getHandler(),
        context.getClass(),
      ]) === true
    );
  }
}

function targetShop(
  request: AuthedRequest,
  shopParam: string | undefined,
  session: SessionState,
): string | null {
  if (shopParam) {
    const value = request.params[shopParam];
    return typeof value === 'string' ? value : null;
  }
  return session.shopId;
}
