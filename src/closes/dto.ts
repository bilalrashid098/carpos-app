import {
  Allow,
  IsBoolean,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  Min,
} from 'class-validator';

export class SaveLabourCloseDto {
  @IsInt()
  @Min(0)
  pocketAdjusted!: number;

  /** Omit to keep the stored mode. Null clears an override. */
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(10_000)
  overrideBps?: number | null;

  @IsBoolean()
  lock!: boolean;

  /** Accepted and ignored. The session decides the shop. */
  @Allow()
  @IsOptional()
  shopId?: string;
}

export class CloseDayQueryDto {
  @IsOptional()
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  day?: string;
}
