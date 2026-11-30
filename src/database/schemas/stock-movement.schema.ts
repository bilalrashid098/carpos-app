import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';
import { enumString, integer, objectId } from '../fields';

export const stockMovementReason = {
  stock_in: 'stock_in',
  issue: 'issue',
  return_line: 'return_line',
  delete_line: 'delete_line',
  void: 'void',
} as const;

@Schema({ collection: 'stockmovements' })
export class StockMovement {
  @Prop(objectId({ ref: 'Shop' }))
  shopId!: unknown;

  @Prop(objectId({ ref: 'Product' }))
  productId!: unknown;

  @Prop(integer({ required: true }))
  qtyDelta!: number;

  @Prop(integer({ required: true, min: 0 }))
  unitCost!: number;

  @Prop({ type: String, default: null })
  supplierName!: string | null;

  @Prop(enumString(Object.values(stockMovementReason)))
  reason!: string;

  @Prop({ required: true, trim: true })
  refType!: string;

  @Prop(objectId())
  refId!: unknown;
}

export type StockMovementDocument = HydratedDocument<StockMovement>;
export const StockMovementSchema = SchemaFactory.createForClass(StockMovement);
