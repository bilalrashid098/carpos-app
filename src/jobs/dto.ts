import {
  Allow,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Min,
  ValidateIf,
} from 'class-validator';

export class OpenJobDto {
  @IsOptional()
  @IsString()
  plate?: string;

  /** Accepted and ignored. The session decides the shop. */
  @Allow()
  @IsOptional()
  shopId?: string;
}

export class SetJobMechanicDto {
  @ValidateIf((_, value) => value !== null)
  @IsString()
  @IsNotEmpty()
  mechanicId!: string | null;

  @Allow()
  @IsOptional()
  shopId?: string;
}

export class AddStockLineDto {
  @IsString()
  @IsNotEmpty()
  productId!: string;

  @IsInt()
  @Min(1)
  qty!: number;

  @IsString()
  @IsNotEmpty()
  clientLineId!: string;

  @IsOptional()
  @IsIn(['stock', 'outside'])
  kind?: 'stock' | 'outside';

  @Allow()
  @IsOptional()
  shopId?: string;
}

export class UpdateLineQtyDto {
  @IsInt()
  @Min(1)
  qty!: number;

  @Allow()
  @IsOptional()
  shopId?: string;
}

export class UpdateLinePriceDto {
  @IsInt()
  @Min(0)
  unitPrice!: number;

  @Allow()
  @IsOptional()
  shopId?: string;
}
