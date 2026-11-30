import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';
import { rentPlan, shopStatus } from '../../contract';
import { dayKey, enumString, integer } from '../fields';

@Schema({ collection: 'shops' })
export class Shop {
  @Prop({ required: true, trim: true })
  name!: string;

  @Prop({ required: true, trim: true })
  city!: string;

  @Prop({ required: true, trim: true })
  code!: string;

  @Prop(enumString(Object.values(shopStatus)))
  status!: string;

  @Prop({ type: Date, required: true })
  trialEndsAt!: Date;

  @Prop(dayKey(false))
  paidThrough!: string | null;

  @Prop(enumString(Object.values(rentPlan), false))
  rentPlan!: string | null;

  @Prop(integer({ required: true, min: 0, default: 0 }))
  openingFloat!: number;

  @Prop({ type: Date, default: null })
  lastSaleAt!: Date | null;
}

export type ShopDocument = HydratedDocument<Shop>;
export const ShopSchema = SchemaFactory.createForClass(Shop);

ShopSchema.index({ code: 1 }, { unique: true });
