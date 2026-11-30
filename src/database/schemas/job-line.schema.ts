import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';
import { lineKind, outsidePaidBy } from '../../contract';
import { dayKey, enumString, integer, objectId } from '../fields';

@Schema({ collection: 'joblines' })
export class JobLine {
  @Prop(objectId({ ref: 'Shop' }))
  shopId!: unknown;

  @Prop(objectId({ ref: 'Job' }))
  jobId!: unknown;

  @Prop(enumString(Object.values(lineKind)))
  kind!: string;

  @Prop(objectId({ required: false, ref: 'Product', default: null }))
  productId!: unknown;

  @Prop({ required: true, trim: true })
  name!: string;

  @Prop(integer({ required: true, min: 0 }))
  qty!: number;

  @Prop(integer({ default: null, min: 0 }))
  catalogPrice!: number | null;

  @Prop(integer({ default: null, min: 0 }))
  unitPrice!: number | null;

  @Prop(integer({ default: null, min: 0 }))
  cost!: number | null;

  @Prop({ required: true, trim: true })
  clientLineId!: string;

  @Prop({ type: Date, required: true })
  savedAt!: Date;

  @Prop(dayKey())
  dayKey!: string;

  @Prop({ type: String, default: null })
  outsideFrom!: string | null;

  @Prop(integer({ default: null, min: 0 }))
  outsidePaid!: number | null;

  @Prop(integer({ default: null, min: 0 }))
  outsideCharge!: number | null;

  @Prop(enumString(Object.values(outsidePaidBy), false))
  outsidePaidBy!: string | null;

  @Prop({ type: Date, default: null })
  deletedAt!: Date | null;
}

export type JobLineDocument = HydratedDocument<JobLine>;
export const JobLineSchema = SchemaFactory.createForClass(JobLine);

JobLineSchema.index({ shopId: 1, clientLineId: 1 }, { unique: true });
JobLineSchema.index({ shopId: 1, jobId: 1 });
