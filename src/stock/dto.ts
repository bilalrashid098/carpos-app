import { Allow, IsInt, IsOptional, IsString, Min } from 'class-validator';

export class StockInDto {
  @IsString()
  productId!: string;

  @IsInt()
  @Min(1)
  qty!: number;

  @IsInt()
  @Min(0)
  unitCost!: number;

  @IsOptional()
  @IsString()
  supplierName?: string;

  /** Accepted and ignored. The session decides the shop. */
  @Allow()
  @IsOptional()
  shopId?: string;
}
