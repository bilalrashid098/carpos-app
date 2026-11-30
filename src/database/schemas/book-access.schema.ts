import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';
import { objectId } from '../fields';

@Schema({ collection: 'bookaccesses' })
export class BookAccess {
  @Prop(objectId({ ref: 'User' }))
  superAdminId!: unknown;

  @Prop(objectId({ ref: 'Shop' }))
  shopId!: unknown;

  @Prop({ required: true, trim: true })
  reason!: string;

  @Prop({ type: Date, required: true })
  startedAt!: Date;

  @Prop({ type: Date, default: null })
  endedAt!: Date | null;

  @Prop({ type: Date, required: true })
  expiresAt!: Date;
}

export type BookAccessDocument = HydratedDocument<BookAccess>;
export const BookAccessSchema = SchemaFactory.createForClass(BookAccess);
