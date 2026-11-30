import {
  Allow,
  IsBoolean,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
} from 'class-validator';

export class CreateOperatorDto {
  @IsString()
  @IsNotEmpty()
  name!: string;

  @IsString()
  @Matches(/^\d{4,6}$/)
  pin!: string;

  /** Accepted and ignored. The session decides the shop. */
  @Allow()
  @IsOptional()
  shopId?: string;
}

export class UpdateOperatorDto {
  @IsBoolean()
  active!: boolean;

  @Allow()
  @IsOptional()
  shopId?: string;
}

export class SetOperatorPinDto {
  @IsString()
  @Matches(/^\d{4,6}$/)
  pin!: string;

  @Allow()
  @IsOptional()
  shopId?: string;
}

export class CreateShopAdminDto {
  @IsString()
  @IsNotEmpty()
  name!: string;

  @IsString()
  @IsNotEmpty()
  password!: string;

  @IsOptional()
  @IsString()
  email?: string;

  @IsOptional()
  @IsString()
  phone?: string;

  @Allow()
  @IsOptional()
  shopId?: string;
}
