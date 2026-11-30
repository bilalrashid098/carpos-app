import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';
import { integer, objectId } from '../fields';

@Schema({ collection: 'products' })
export class Product {
  @Prop(objectId({ ref: 'Shop' }))
  shopId!: unknown;

  @Prop({ required: true, trim: true })
  name!: string;

  @Prop(integer({ required: true, min: 0 }))
  catalogPrice!: number;

  @Prop(integer({ required: true, min: 0 }))
  cost!: number;

  @Prop(integer({ required: true, min: 0, default: 0 }))
  qty!: number;

  @Prop({ required: true, trim: true })
  unit!: string;

  @Prop({ required: true, trim: true })
  barcode!: string;

  @Prop({ required: true, default: true })
  active!: boolean;
}

export type ProductDocument = HydratedDocument<Product>;
export const ProductSchema = SchemaFactory.createForClass(Product);

ProductSchema.index({ shopId: 1, barcode: 1 }, { unique: true });
ProductSchema.index({ shopId: 1, name: 1 });
