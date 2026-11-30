import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Schema as MongooseSchema } from 'mongoose';
import { closeStatus, handshakeDirection, percentMode } from '../../contract';
import { basisPoints, dayKey, enumString, integer, objectId } from '../fields';

@Schema({ collection: 'labourcloses' })
export class LabourClose {
  @Prop(objectId({ ref: 'Shop' }))
  shopId!: unknown;

  @Prop(objectId({ ref: 'Mechanic' }))
  mechanicId!: unknown;

  @Prop(dayKey())
  dayKey!: string;

  @Prop(enumString(Object.values(closeStatus)))
  status!: string;

  @Prop(enumString(Object.values(percentMode)))
  percentMode!: string;

  @Prop(basisPoints(false))
  overrideBps!: number | null;

  @Prop(integer({ required: true, min: 0 }))
  labourTotal!: number;

  @Prop(integer({ required: true, min: 0 }))
  labourKeep!: number;

  @Prop(integer({ required: true, min: 0 }))
  outsideHePaid!: number;

  @Prop(integer({ required: true, min: 0 }))
  pocketPrefilled!: number;

  @Prop(integer({ default: null }))
  pocketAdjusted!: number | null;

  @Prop(integer({ required: true }))
  pocketDifference!: number;

  @Prop(enumString(Object.values(handshakeDirection)))
  direction!: string;

  @Prop(integer({ required: true, min: 0 }))
  amount!: number;

  @Prop({ required: true })
  sentence!: string;

  @Prop({ type: [String], default: () => [] })
  previousSentences!: string[];

  @Prop({
    type: [MongooseSchema.Types.ObjectId],
    ref: 'Job',
    default: () => [],
  })
  jobIds!: unknown[];
}

export type LabourCloseDocument = HydratedDocument<LabourClose>;
export const LabourCloseSchema = SchemaFactory.createForClass(LabourClose);
