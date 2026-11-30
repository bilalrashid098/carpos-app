import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';
import { basisPoints, integer, objectId } from '../fields';

@Schema({ collection: 'mechanics' })
export class Mechanic {
  @Prop(objectId({ ref: 'Shop' }))
  shopId!: unknown;

  @Prop({ required: true, trim: true })
  name!: string;

  @Prop(basisPoints())
  shopShareBps!: number;

  @Prop({ required: true, default: true })
  active!: boolean;

  @Prop(integer({ required: true, default: 0 }))
  balance!: number;
}

export type MechanicDocument = HydratedDocument<Mechanic>;
export const MechanicSchema = SchemaFactory.createForClass(Mechanic);
