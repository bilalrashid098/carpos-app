import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';
import { dayKey, integer, objectId } from '../fields';

@Schema({ collection: 'drawercounts' })
export class DrawerCount {
  @Prop(objectId({ ref: 'Shop' }))
  shopId!: unknown;

  @Prop(dayKey())
  dayKey!: string;

  @Prop(integer({ required: true, min: 0 }))
  openingFloat!: number;

  @Prop(integer({ required: true }))
  expected!: number;

  @Prop(integer({ required: true, min: 0 }))
  counted!: number;

  @Prop(integer({ required: true }))
  difference!: number;

  @Prop({ type: String, default: null })
  note!: string | null;

  @Prop(integer({ required: true }))
  partsSales!: number;

  @Prop(integer({ required: true }))
  partsProfit!: number;

  @Prop(integer({ required: true }))
  shopShareEarned!: number;

  @Prop(integer({ required: true }))
  balancesAddedToday!: number;

  @Prop(integer({ required: true }))
  stillOnOpenCars!: number;

  @Prop({ type: Date, required: true })
  countedAt!: Date;

  @Prop(objectId({ ref: 'User' }))
  userId!: unknown;
}

export type DrawerCountDocument = HydratedDocument<DrawerCount>;
export const DrawerCountSchema = SchemaFactory.createForClass(DrawerCount);

DrawerCountSchema.index({ shopId: 1, dayKey: 1 }, { unique: true });
