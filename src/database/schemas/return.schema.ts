import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';
import { returnMode } from '../../contract';
import { dayKey, enumString, integer, objectId } from '../fields';

@Schema({ collection: 'returns' })
export class Return {
  @Prop(objectId({ ref: 'Shop' }))
  shopId!: unknown;

  @Prop(objectId({ ref: 'Job' }))
  jobId!: unknown;

  @Prop(objectId({ ref: 'JobLine' }))
  lineId!: unknown;

  @Prop(integer({ required: true, min: 0 }))
  qty!: number;

  @Prop(integer({ required: true, min: 0 }))
  refund!: number;

  @Prop(integer({ required: true }))
  profitReversed!: number;

  @Prop(dayKey())
  effectDay!: string;

  @Prop(enumString(Object.values(returnMode)))
  mode!: string;

  @Prop(objectId({ ref: 'User' }))
  userId!: unknown;
}

export type ReturnDocument = HydratedDocument<Return>;
export const ReturnSchema = SchemaFactory.createForClass(Return);
