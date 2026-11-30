import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';
import { objectId } from '../fields';

@Schema({ collection: 'customers' })
export class Customer {
  @Prop(objectId({ ref: 'Shop' }))
  shopId!: unknown;

  @Prop({ required: true, trim: true })
  phoneCanonical!: string;

  @Prop({ required: true, trim: true })
  name!: string;
}

export type CustomerDocument = HydratedDocument<Customer>;
export const CustomerSchema = SchemaFactory.createForClass(Customer);

CustomerSchema.index({ shopId: 1, phoneCanonical: 1 }, { unique: true });
