import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';
import { role } from '../../contract';
import { enumString, objectId } from '../fields';

@Schema({ collection: 'users' })
export class User {
  @Prop(objectId({ required: false, ref: 'Shop', default: null }))
  shopId!: unknown;

  @Prop(enumString(Object.values(role)))
  role!: string;

  @Prop({ required: true, trim: true })
  name!: string;

  @Prop({ type: String, default: null })
  email!: string | null;

  @Prop({ type: String, default: null })
  phone!: string | null;

  @Prop({ type: String, default: null, select: false })
  passwordHash!: string | null;

  @Prop({ type: String, default: null, select: false })
  pinHash!: string | null;

  @Prop({ required: true, default: true })
  active!: boolean;
}

export type UserDocument = HydratedDocument<User>;
export const UserSchema = SchemaFactory.createForClass(User);
