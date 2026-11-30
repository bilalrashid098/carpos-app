import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';
import { dayKey, enumString, integer, objectId } from '../fields';

export const balanceReason = {
  opening: 'opening',
  adjustment: 'adjustment',
  void_clawback: 'void_clawback',
} as const;

@Schema({ collection: 'balanceledgers' })
export class BalanceLedger {
  @Prop(objectId({ ref: 'Shop' }))
  shopId!: unknown;

  @Prop(objectId({ ref: 'Mechanic' }))
  mechanicId!: unknown;

  @Prop(dayKey())
  dayKey!: string;

  @Prop(integer({ required: true }))
  amount!: number;

  @Prop(enumString(Object.values(balanceReason)))
  reason!: string;

  @Prop({ type: String, default: null })
  note!: string | null;

  @Prop(objectId({ ref: 'User' }))
  userId!: unknown;
}

export type BalanceLedgerDocument = HydratedDocument<BalanceLedger>;
export const BalanceLedgerSchema = SchemaFactory.createForClass(BalanceLedger);
