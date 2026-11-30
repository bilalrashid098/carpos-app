import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';
import { dayKey, integer, objectId } from '../fields';

@Schema({ collection: 'voidreversals' })
export class VoidReversal {
  @Prop(objectId({ ref: 'Shop' }))
  shopId!: unknown;

  @Prop(objectId({ ref: 'Job' }))
  jobId!: unknown;

  @Prop(dayKey())
  effectDay!: string;

  @Prop(integer({ required: true, min: 0 }))
  refund!: number;

  @Prop(integer({ required: true, min: 0 }))
  partsRefund!: number;

  @Prop(integer({ required: true }))
  profitReversed!: number;

  @Prop(integer({ required: true, min: 0 }))
  labourKeepClawback!: number;

  @Prop(objectId({ ref: 'User' }))
  userId!: unknown;

  @Prop({ type: String, default: null })
  note!: string | null;
}

export type VoidReversalDocument = HydratedDocument<VoidReversal>;
export const VoidReversalSchema = SchemaFactory.createForClass(VoidReversal);
