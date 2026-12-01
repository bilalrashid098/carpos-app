import { IsOptional, IsString } from 'class-validator';

export class HistoryQueryDto {
  @IsOptional()
  @IsString()
  phone?: string;

  @IsOptional()
  @IsString()
  plate?: string;
}
