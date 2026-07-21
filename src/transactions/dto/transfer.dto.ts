import { IsNumber, IsOptional, IsString, IsUUID, Min } from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class TransferDto {
  @ApiProperty({ example: 'uuid-of-source-account' })
  @IsUUID()
  fromAccountId!: string;

  @ApiProperty({ example: 'uuid-of-destination-account' })
  @IsUUID()
  toAccountId!: string;

  @ApiProperty({ example: 100.00, description: 'Amount in source currency' })
  @IsNumber()
  @Min(0.01)
  amount!: number;

  @ApiPropertyOptional({ example: 'Transfer to savings' })
  @IsOptional()
  @IsString()
  description?: string;
}
