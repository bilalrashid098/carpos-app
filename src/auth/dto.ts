import { Allow, IsNotEmpty, IsOptional, IsString } from 'class-validator';

export class AdminLoginDto {
  @IsOptional()
  @IsString()
  email?: string;

  @IsOptional()
  @IsString()
  phone?: string;

  @IsString()
  @IsNotEmpty()
  password!: string;

  /** Accepted and ignored. The session decides the shop. */
  @Allow()
  @IsOptional()
  shopId?: string;
}

export class OperatorLoginDto {
  @IsString()
  @IsNotEmpty()
  shopCode!: string;

  @IsString()
  @IsNotEmpty()
  pin!: string;

  @Allow()
  @IsOptional()
  shopId?: string;
}
