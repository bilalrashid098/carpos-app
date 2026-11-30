import { Inject, Injectable } from '@nestjs/common';
import { getModelToken } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import type { BooksBanner } from '../contract';
import { AuditService } from '../audit/audit.service';
import { BookAccess } from '../database';
import { Shop } from '../database';
import { notFound } from '../common/app-error';
import { idOf } from '../common/doc-id';

const BOOKS_MS = 60 * 60 * 1000;

@Injectable()
export class BooksService {
  constructor(
    @Inject(getModelToken(BookAccess.name))
    private readonly access: Model<BookAccess>,
    @Inject(getModelToken(Shop.name))
    private readonly shops: Model<Shop>,
    private readonly audit: AuditService,
  ) {}

  async open(
    actorId: string,
    shopId: string,
    reason: string,
  ): Promise<BooksBanner> {
    if (!Types.ObjectId.isValid(shopId) || !Types.ObjectId.isValid(actorId)) {
      throw notFound();
    }
    const shop = await this.shops.findById(shopId);
    if (!shop) {
      throw notFound();
    }

    const now = new Date();
    const live = await this.access.find({
      superAdminId: actorId,
      endedAt: null,
      expiresAt: { $gt: now },
    });
    for (const row of live) {
      row.endedAt = now;
      await row.save();
      await this.audit.record({
        actorId,
        shopId: String(row.shopId),
        action: 'books.end',
        entity: 'BookAccess',
        entityId: idOf(row),
        meta: { replaced: true },
      });
    }

    const created = await this.access.create({
      superAdminId: actorId,
      shopId,
      reason: reason.trim(),
      startedAt: now,
      endedAt: null,
      expiresAt: new Date(now.getTime() + BOOKS_MS),
    });
    await this.audit.record({
      actorId,
      shopId,
      action: 'books.open',
      entity: 'BookAccess',
      entityId: idOf(created),
      meta: { reason: reason.trim() },
    });

    return {
      shopId,
      shopName: shop.name,
      expiresAt: created.expiresAt.toISOString(),
    };
  }

  async end(actorId: string, shopId: string): Promise<void> {
    if (!Types.ObjectId.isValid(shopId) || !Types.ObjectId.isValid(actorId)) {
      throw notFound();
    }
    const row = await this.access.findOne({
      superAdminId: actorId,
      shopId,
      endedAt: null,
      expiresAt: { $gt: new Date() },
    });
    if (!row) {
      throw notFound();
    }
    row.endedAt = new Date();
    await row.save();
    await this.audit.record({
      actorId,
      shopId,
      action: 'books.end',
      entity: 'BookAccess',
      entityId: idOf(row),
    });
  }
}
