import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Schema as MongooseSchema } from 'mongoose';
import { objectId } from '../fields';

@Schema({ collection: 'auditevents' })
export class AuditEvent {
  @Prop(objectId({ ref: 'User' }))
  actorId!: unknown;

  @Prop(objectId({ ref: 'Shop' }))
  shopId!: unknown;

  @Prop({ required: true, trim: true })
  action!: string;

  @Prop({ required: true, trim: true })
  entity!: string;

  @Prop(objectId())
  entityId!: unknown;

  @Prop({ type: Date, required: true })
  at!: Date;

  @Prop({ type: MongooseSchema.Types.Mixed, default: () => ({}) })
  meta!: Record<string, unknown>;
}

export type AuditEventDocument = HydratedDocument<AuditEvent>;
export const AuditEventSchema = SchemaFactory.createForClass(AuditEvent);

AuditEventSchema.index({ shopId: 1, at: 1 });

function rejectAuditMutation(): never {
  throw new Error('AuditEvent is append-only');
}

const queryOnlyEvents = [
  'updateMany',
  'replaceOne',
  'deleteMany',
  'findOneAndUpdate',
  'findOneAndDelete',
  'findOneAndReplace',
] as const;

for (const event of queryOnlyEvents) {
  AuditEventSchema.pre(event, rejectAuditMutation);
}

// These two names are both document methods and queries. A hook without
// `document: true` does not run for `doc.updateOne()` or `doc.deleteOne()`.
AuditEventSchema.pre(
  'updateOne',
  { document: true, query: true },
  rejectAuditMutation,
);
AuditEventSchema.pre(
  'deleteOne',
  { document: true, query: true },
  rejectAuditMutation,
);

AuditEventSchema.pre('bulkWrite', function rejectAuditBulkWrite(ops) {
  for (const op of ops) {
    const kinds = Object.keys(op);
    if (kinds.length !== 1 || kinds[0] !== 'insertOne') {
      rejectAuditMutation();
    }
  }
});

AuditEventSchema.pre('save', function rejectAuditUpdate() {
  if (!this.isNew) {
    rejectAuditMutation();
  }
});
