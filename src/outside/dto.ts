import {
  Allow,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Max,
  Min,
} from 'class-validator';
import { Type } from 'class-transformer';

export class AddOutsideLineDto {
  @IsString()
  @IsNotEmpty()
  name!: string;

  /** Blank uses the last outside shop saved in this shop today. */
  @IsOptional()
  @IsString()
  from?: string;

  @IsInt()
  @Min(0)
  paid!: number;

  @IsInt()
  @Min(0)
  charge!: number;

  @IsIn(['shop', 'mechanic'])
  paidBy!: 'shop' | 'mechanic';

  @IsString()
  @IsNotEmpty()
  clientLineId!: string;

  @IsOptional()
  @IsIn(['stock', 'outside'])
  kind?: 'stock' | 'outside';

  /** Accepted and ignored. The session decides the shop. */
  @Allow()
  @IsOptional()
  shopId?: string;
}

export class OutsideLinesQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(366)
  days?: number;
}
