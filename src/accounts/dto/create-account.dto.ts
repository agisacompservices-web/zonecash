import { IsEnum, IsNotEmpty, IsOptional, IsString } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';
import { AccountType, Currency } from '../../generated/client/enums';

export class CreateAccountDto {
  @ApiProperty({ enum: AccountType, example: AccountType.PERSONAL })
  @IsEnum(AccountType)
  @IsNotEmpty()
  type: AccountType;

  @ApiProperty({ enum: Currency, example: Currency.HTG })
  @IsEnum(Currency)
  @IsNotEmpty()
  currency: Currency;

  @ApiProperty({ example: '#0052cc', description: 'Hex color for UI branding' })
  @IsString()
  @IsNotEmpty()
  color: string;

  @ApiProperty({ example: 'wallet', description: 'Icon identifier for the frontend' })
  @IsString()
  @IsNotEmpty()
  icon: string;

  @ApiProperty({ example: 'My Awesome Business', description: 'Optional custom name for the account', required: false })
  @IsString()
  @IsOptional()
  name?: string;

  @ApiProperty({ example: 'fee-payment-account-uuid', description: 'Optional account ID to pay the registration fee', required: false })
  @IsString()
  @IsOptional()
  feeAccountId?: string;
}
