import { Allow, IsNotEmpty, IsOptional, IsString } from 'class-validator';

export class CustomerQueryDto {
  @IsString()
  @IsNotEmpty()
  phone!: string;
}

export class RenameCustomerDto {
  @IsString()
  @IsNotEmpty()
  name!: string;

  /** Accepted and ignored. The session decides the shop. */
  @Allow()
  @IsOptional()
  shopId?: string;
}
