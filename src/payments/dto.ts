import {
  Allow,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Min,
} from 'class-validator';
import { cashSide } from '../contract';

export class PayJobDto {
  @IsString()
  @IsNotEmpty()
  phone!: string;

  @IsString()
  @IsNotEmpty()
  printedName!: string;

  @IsInt()
  @Min(0)
  labour!: number;

  @IsInt()
  @Min(0)
  cashShop!: number;

  @IsInt()
  @Min(0)
  cashMechanic!: number;

  @IsString()
  @IsNotEmpty()
  clientPaymentId!: string;

  /** Accepted and ignored. The session decides the shop. */
  @Allow()
  @IsOptional()
  shopId?: string;
}

export class CorrectLabourDto {
  @IsInt()
  @Min(0)
  labour!: number;

  @IsOptional()
  @IsIn([cashSide.shop, cashSide.mechanic])
  side?: 'shop' | 'mechanic';

  @Allow()
  @IsOptional()
  shopId?: string;
}

export class CorrectLinePriceDto {
  @IsInt()
  @Min(0)
  unitPrice!: number;

  @IsOptional()
  @IsIn([cashSide.shop, cashSide.mechanic])
  side?: 'shop' | 'mechanic';

  @Allow()
  @IsOptional()
  shopId?: string;
}
