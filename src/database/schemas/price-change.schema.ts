import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';
import { integer, objectId } from '../fields';

@Schema({ collection: 'pricechanges' })
export class PriceChange {
  @Prop(objectId({ ref: 'Shop' }))
  shopId!: unknown;

  @Prop(objectId({ ref: 'JobLine' }))
  lineId!: unknown;

  @Prop(integer({ required: true, min: 0 }))
  oldPrice!: number;

  @Prop(integer({ required: true, min: 0 }))
  newPrice!: number;

  @Prop(objectId({ ref: 'User' }))
  userId!: unknown;

  @Prop({ type: Date, required: true })
  at!: Date;

  @Prop({ required: true })
  belowCost!: boolean;
}

export type PriceChangeDocument = HydratedDocument<PriceChange>;
export const PriceChangeSchema = SchemaFactory.createForClass(PriceChange);
