import {
  Allow,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  Min,
} from 'class-validator';
import { rentPlan, type RentPlan } from '../contract';

export class CreateShopDto {
  @IsString()
  @IsNotEmpty()
  name!: string;

  @IsString()
  @IsNotEmpty()
  city!: string;

  @IsString()
  @Matches(/^[A-Za-z0-9]{4,8}$/)
  code!: string;

  @Allow()
  @IsOptional()
  shopId?: string;
}

export class UpdateShopDto {
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  name?: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  city?: string;

  @IsOptional()
  @IsString()
  @Matches(/^[A-Za-z0-9]{4,8}$/)
  code?: string;

  @Allow()
  @IsOptional()
  shopId?: string;
}

export class MarkPaidDto {
  @IsIn([rentPlan.monthly, rentPlan.yearly, rentPlan.intro])
  rentPlan!: RentPlan;
}

export class UpdateShopSettingsDto {
  @IsInt()
  @Min(0)
  openingFloat!: number;

  @Allow()
  @IsOptional()
  shopId?: string;
}
