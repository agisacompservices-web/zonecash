import { IsEnum, IsNumber, IsOptional, IsString, IsUUID, Min } from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { TransactionType, TransactionStatus } from '../../generated/client/enums';

export class CreateTransactionDto {
  @ApiProperty({ example: 'uuid-of-account' })
  @IsUUID()
  accountId!: string;

  @ApiProperty({ enum: TransactionType })
  @IsEnum(TransactionType)
  type!: TransactionType;

  @ApiProperty({ example: 150.00, description: 'Positive amount — direction determined by type' })
  @IsNumber()
  @Min(0.01)
  amount!: number;

  @ApiProperty({ example: 'Amazon.com' })
  @IsString()
  description!: string;

  @ApiPropertyOptional({ enum: TransactionStatus, default: TransactionStatus.COMPLETED })
  @IsOptional()
  @IsEnum(TransactionStatus)
  status?: TransactionStatus;
}
