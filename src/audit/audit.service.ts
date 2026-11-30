import { Inject, Injectable } from '@nestjs/common';
import { getModelToken } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { AuditEvent } from '../database';

export type AuditRecord = {
  actorId: string;
  shopId: string;
  action: string;
  entity: string;
  entityId: string;
  meta?: Record<string, unknown>;
};

@Injectable()
export class AuditService {
  constructor(
    @Inject(getModelToken(AuditEvent.name))
    private readonly events: Model<AuditEvent>,
  ) {}

  async record(input: AuditRecord): Promise<void> {
    await this.events.create({
      actorId: input.actorId,
      shopId: input.shopId,
      action: input.action,
      entity: input.entity,
      entityId: input.entityId,
      at: new Date(),
      meta: input.meta ?? {},
    });
  }
}
