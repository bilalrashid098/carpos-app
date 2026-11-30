import {
  createParamDecorator,
  ExecutionContext,
  SetMetadata,
} from '@nestjs/common';
import type { Request } from 'express';
import type { PermissionAction, Role } from '../contract';
import { unauthorized } from './app-error';
import type { SessionState } from './session';

export const IS_PUBLIC = 'carpos:public';
export const Public = () => SetMetadata(IS_PUBLIC, true);

export const ROLES = 'carpos:roles';
export const Roles = (...allowed: readonly Role[]) =>
  SetMetadata(ROLES, allowed);

export const PERMISSION = 'carpos:permission';
export const ShopPermission = (action: PermissionAction) =>
  SetMetadata(PERMISSION, action);

/** A shop's own books: products, jobs, settings. Not the super-admin shop registry. */
export const OPERATIONAL = 'carpos:operational';
export const Operational = () => SetMetadata(OPERATIONAL, true);

/** Opening a job, adding a line, or taking payment. */
export const BILL_WRITE = 'carpos:bill-write';
export const BillWrite = () => SetMetadata(BILL_WRITE, true);

export const SHOP_PARAM = 'carpos:shop-param';
export const ShopParam = (name: string) => SetMetadata(SHOP_PARAM, name);

/**
 * Books access blocks every other write. Logout, open, and end stay available.
 */
export const ALLOWS_BOOKS_WRITE = 'carpos:allows-books-write';
export const AllowsBooksWrite = () => SetMetadata(ALLOWS_BOOKS_WRITE, true);

export type AuthedRequest = Request & { carposSession?: SessionState };

export const CurrentSession = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): SessionState => {
    const request = ctx.switchToHttp().getRequest<AuthedRequest>();
    if (!request.carposSession) {
      throw unauthorized();
    }
    return request.carposSession;
  },
);
