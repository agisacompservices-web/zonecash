import { IsOptional, IsString } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

export class UpdateAccountDto {
  @ApiProperty({ example: '#e31c3d', required: false })
  @IsString()
  @IsOptional()
  color?: string;

  @ApiProperty({ example: 'credit-card', required: false })
  @IsString()
  @IsOptional()
  icon?: string;

  @ApiProperty({ example: 'POTEL BANM', required: false })
  @IsString()
  @IsOptional()
  name?: string;

  @ApiProperty({ example: 50000, required: false })
  @IsOptional()
  transactionLimit?: number;
}
