import {
  Allow,
  Equals,
  IsInt,
  IsOptional,
  IsString,
  Min,
} from 'class-validator';

export class CountDrawerDto {
  @IsInt()
  @Min(0)
  counted!: number;

  @Equals(true)
  confirm!: boolean;

  @IsOptional()
  @IsString()
  note?: string;

  /** Accepted and ignored. The session decides the shop. */
  @Allow()
  @IsOptional()
  shopId?: string;
}
