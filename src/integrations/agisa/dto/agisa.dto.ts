import {
  IsNotEmpty,
  IsNumber,
  IsString,
  IsOptional,
  IsEnum,
  Min,
  IsDateString,
  Matches,
} from 'class-validator';
import { Type } from 'class-transformer';
import { Currency } from '../../../generated/client/enums';
import { IsBoolean } from 'class-validator';

const ACCOUNT_NUMBER_REGEX = /^\d{3}-\d{2}-\d{4}$/;

/**
 * Limit minimòm operasyon ZoneCash <-> Agisa.
 */
export const FINTECH_MIN_AMOUNTS: Record<Currency, number> = {
  HTG: 25,
  USD: 5,
};

export class RequestDepositOtpDto {
  @IsNotEmpty()
  @IsString()
  @Matches(ACCOUNT_NUMBER_REGEX, {
    message: 'accountNumber dwe nan fòma XXX-XX-XXXX',
  })
  accountNumber!: string;

  @IsNotEmpty()
  @IsNumber()
  @Min(0.01)
  amount!: number;

  @IsOptional()
  @IsEnum(Currency)
  currency?: Currency;

  @IsOptional()
  @IsString()
  sellerCode?: string;

  @IsOptional()
  @IsString()
  description?: string;
}

export class CancelDepositOtpDto {
  @IsNotEmpty()
  @IsString()
  @Matches(ACCOUNT_NUMBER_REGEX, {
    message: 'accountNumber dwe nan fòma XXX-XX-XXXX',
  })
  accountNumber!: string;

  @IsNotEmpty()
  @IsNumber()
  @Min(0.01)
  amount!: number;

  @IsOptional()
  @IsEnum(Currency)
  currency?: Currency;

  @IsOptional()
  @IsString()
  sellerCode?: string;
}

/**
 * Endpoint: POST /integrations/agisa/credit-account
 * Agisa rele lè yon Seller fè yon depo nan kont kliyan.
 */
export class CreditAccountDto {
  @IsNotEmpty()
  @IsString()
  @Matches(ACCOUNT_NUMBER_REGEX, {
    message: 'accountNumber dwe nan fòma XXX-XX-XXXX',
  })
  accountNumber!: string;

  @IsNotEmpty()
  @IsNumber()
  @Min(0.01)
  amount!: number;

  @IsNotEmpty()
  @IsEnum(Currency)
  currency!: Currency;

  @IsNotEmpty()
  @IsString()
  sellerCode!: string;

  @IsOptional()
  @IsString()
  sellerName?: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsBoolean()
  isRemote?: boolean;

  @IsOptional()
  @IsString()
  otpCode?: string;
}

/**
 * Endpoint: POST /integrations/agisa/debit-account
 * Agisa rele lè yon retrè konfime (rare — pi byen itilize webhook flow la).
 */
export class DebitAccountDto {
  @IsNotEmpty()
  @IsString()
  @Matches(ACCOUNT_NUMBER_REGEX)
  accountNumber!: string;

  @IsNotEmpty()
  @IsNumber()
  @Min(0.01)
  amount!: number;

  @IsNotEmpty()
  @IsEnum(Currency)
  currency!: Currency;

  @IsNotEmpty()
  @IsString()
  sellerCode!: string;

  @IsOptional()
  @IsString()
  description?: string;
}

/**
 * Endpoint: POST /integrations/agisa/request-withdrawal
 * Mobile app rele lè kliyan vle retire kòb nan men yon seller.
 * Sa deklanche webhook bay Agisa, e si Agisa aksepte, n debite kont la
 * epi voye notif push.
 */
export class RequestWithdrawalDto {
  @IsNotEmpty()
  @IsString()
  @Matches(ACCOUNT_NUMBER_REGEX)
  accountNumber!: string;

  @IsNotEmpty()
  @IsNumber()
  @Min(0.01)
  amount!: number;

  @IsNotEmpty()
  @IsEnum(Currency)
  currency!: Currency;

  @IsNotEmpty()
  @IsString()
  sellerCode!: string;

  @IsOptional()
  @IsString()
  description?: string;
}

/**
 * Filtè rapò.
 */
export class AgisaReportingQueryDto {
  @IsOptional()
  @IsDateString()
  startDate?: string;

  @IsOptional()
  @IsDateString()
  endDate?: string;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  page?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  limit?: number;
}

export class AgisaUsersQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  page?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  limit?: number;

  @IsOptional()
  @IsString()
  search?: string;
}

export class AgisaUserTransactionsQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  page?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  limit?: number;

  @IsOptional()
  @IsString()
  type?: string;

  @IsOptional()
  @IsString()
  accountId?: string;

  @IsOptional()
  @IsDateString()
  startDate?: string;

  @IsOptional()
  @IsDateString()
  endDate?: string;
}

export class UpdateExchangeRateDto {
  @IsNotEmpty()
  @IsNumber()
  @Min(0.0001)
  vente!: number;

  @IsNotEmpty()
  @IsNumber()
  @Min(0.0001)
  achat!: number;

  @IsNotEmpty()
  @IsNumber()
  @Min(0.0001)
  reference!: number;
}
