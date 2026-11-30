import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';
import { jobStatus } from '../../contract';
import { basisPoints, dayKey, enumString, integer, objectId } from '../fields';

@Schema({ collection: 'jobs', timestamps: true })
export class Job {
  @Prop(objectId({ ref: 'Shop' }))
  shopId!: unknown;

  @Prop({ type: String, default: null })
  plateDisplay!: string | null;

  @Prop({ type: String, default: null })
  plateKey!: string | null;

  @Prop(objectId({ required: false, ref: 'Mechanic', default: null }))
  mechanicId!: unknown;

  @Prop(enumString(Object.values(jobStatus)))
  status!: string;

  @Prop(objectId({ required: false, ref: 'Customer', default: null }))
  customerId!: unknown;

  @Prop({ type: String, default: null })
  printedName!: string | null;

  @Prop({ type: String, default: null })
  phone!: string | null;

  @Prop(integer({ required: true, min: 0, default: 0 }))
  labour!: number;

  @Prop(basisPoints(false))
  shopShareBpsSnapshot!: number | null;

  @Prop(integer({ required: true, min: 0, default: 0 }))
  cashShop!: number;

  @Prop(integer({ required: true, min: 0, default: 0 }))
  cashMechanic!: number;

  @Prop({ type: Date, default: null })
  paidAt!: Date | null;

  @Prop(dayKey(false))
  dayKey!: string | null;

  @Prop(objectId({ required: false, ref: 'LabourClose', default: null }))
  closeId!: unknown;

  @Prop({ type: String, default: null })
  clientPaymentId!: string | null;

  declare createdAt: Date;
  declare updatedAt: Date;
}

export type JobDocument = HydratedDocument<Job>;
export const JobSchema = SchemaFactory.createForClass(Job);

JobSchema.index({ shopId: 1, status: 1, updatedAt: 1 });

// Walk-ins store a null plateKey. `$type: 'string'` leaves those out, so only
// open cars with a plate are unique per shop.
JobSchema.index(
  { shopId: 1, plateKey: 1 },
  {
    unique: true,
    partialFilterExpression: {
      status: jobStatus.open,
      plateKey: { $type: 'string' },
    },
  },
);
