import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Put,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';

import { ApiKeyGuard } from '../../auth/guards/api-key.guard';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { AccountType } from '../../generated/client/enums';

import { AgisaIntegrationService } from './agisa.service';
import {
  AgisaReportingQueryDto,
  AgisaUserTransactionsQueryDto,
  AgisaUsersQueryDto,
  CancelDepositOtpDto,
  CreditAccountDto,
  DebitAccountDto,
  RequestWithdrawalDto,
  UpdateExchangeRateDto,
  RequestDepositOtpDto,
} from './dto/agisa.dto';

/**
 * Endpoint integrasyon ZoneCash <-> Agisa.
 *
 * Tout endpoint sa yo (eksepte request-withdrawal ki itilize JWT)
 * pwoteje pa ApiKeyGuard. Yo se entèfas la pou Agisa back-office.
 */
@Controller('integrations/agisa')
export class AgisaIntegrationController {
  constructor(private readonly service: AgisaIntegrationService) { }

  // -------------------------------------------------------------
  // Lookup ak operasyon kont (Agisa rele)
  // -------------------------------------------------------------

  @Get('accounts/lookup/:accountNumber')
  @UseGuards(ApiKeyGuard)
  lookupAccount(@Param('accountNumber') accountNumber: string) {
    return this.service.lookupAccount(accountNumber);
  }

  @Post('deposit/request-otp')
  @UseGuards(ApiKeyGuard)
  requestDepositOtp(@Body() dto: RequestDepositOtpDto) {
    return this.service.requestDepositOtp(dto);
  }

  @Post('deposit/cancel')
  @UseGuards(ApiKeyGuard)
  cancelDeposit(@Body() dto: CancelDepositOtpDto) {
    return this.service.cancelDepositOtp(dto);
  }

  @Post('credit-account')
  @UseGuards(ApiKeyGuard)
  creditAccount(@Body() dto: CreditAccountDto) {
    return this.service.creditAccount(dto);
  }

  @Post('debit-account')
  @UseGuards(ApiKeyGuard)
  debitAccount(@Body() dto: DebitAccountDto) {
    return this.service.debitAccount(dto);
  }

  // -------------------------------------------------------------
  // Mobile-facing endpoint pou kliyan ki vle retire kòb
  // (pwoteje pa JWT — itilizatè ZoneCash la)
  // -------------------------------------------------------------

  @Post('request-withdrawal')
  @UseGuards(JwtAuthGuard)
  requestWithdrawal(@Req() req: any, @Body() dto: RequestWithdrawalDto) {
    return this.service.requestWithdrawal(req.user.id, dto);
  }

  @Get('agents/lookup/:code')
  @UseGuards(JwtAuthGuard)
  lookupAgent(@Param('code') code: string) {
    return this.service.lookupAgent(code);
  }

  // -------------------------------------------------------------
  // Listing / istorik (Agisa rele)
  // -------------------------------------------------------------

  @Get('users')
  @UseGuards(ApiKeyGuard)
  getUsers(@Query() query: AgisaUsersQueryDto) {
    return this.service.getUsersList(query);
  }

  @Get('users/:id/accounts')
  @UseGuards(ApiKeyGuard)
  getUserAccounts(@Param('id') id: string) {
    return this.service.getUserAccounts(id);
  }

  @Get('users/:id/transactions')
  @UseGuards(ApiKeyGuard)
  getUserTransactions(
    @Param('id') id: string,
    @Query() query: AgisaUserTransactionsQueryDto,
  ) {
    return this.service.getUserTransactions(id, query);
  }

  // -------------------------------------------------------------
  // Reporting (Agisa rele)
  // -------------------------------------------------------------

  @Get('reporting/total-deposit')
  @UseGuards(ApiKeyGuard)
  totalDeposits(@Query() query: AgisaReportingQueryDto) {
    return this.service.getTotalDeposits(query);
  }

  @Get('reporting/total-withdrawal')
  @UseGuards(ApiKeyGuard)
  totalWithdrawals(@Query() query: AgisaReportingQueryDto) {
    return this.service.getTotalWithdrawals(query);
  }

  @Get('reporting/total-users')
  @UseGuards(ApiKeyGuard)
  totalUsers(@Query() query: AgisaReportingQueryDto) {
    return this.service.getTotalUsers(query);
  }

  @Get('reporting/total-money')
  @UseGuards(ApiKeyGuard)
  totalMoney(@Query() query: AgisaReportingQueryDto) {
    return this.service.getTotalMoney(query);
  }

  @Get('reporting/total-profits')
  @UseGuards(ApiKeyGuard)
  totalProfits(@Query() query: AgisaReportingQueryDto) {
    return this.service.getTotalProfits(query);
  }

  @Get('reporting/profit-details')
  @UseGuards(ApiKeyGuard)
  profitDetails(@Query() query: AgisaReportingQueryDto) {
    return this.service.getProfitDetails(query);
  }

  // -------------------------------------------------------------
  // Exchange rate (Agisa rele anvan konvèsyon USD → HTG)
  // -------------------------------------------------------------

  @Get('exchange-rate')
  @UseGuards(ApiKeyGuard)
  getExchangeRate() {
    return this.service.getExchangeRate();
  }

  @Patch('exchange-rate')
  @UseGuards(ApiKeyGuard)
  updateExchangeRate(@Body() dto: UpdateExchangeRateDto) {
    console.log('[AgisaIntegrationController] Updating rates with:', dto);
    return this.service.updateExchangeRate(dto);
  }

  @Get('global-change/basket')
  @UseGuards(ApiKeyGuard)
  getGlobalChangeBasket() {
    return this.service.getGlobalChangeBasket();
  }

  @Get('global-change/fees')
  @UseGuards(ApiKeyGuard)
  async getGlobalChangeFees() {
    console.log('[AgisaIntegrationController] getGlobalChangeFees called');
    try {
      const fees = await this.service.getGlobalChangeFees();
      console.log('[AgisaIntegrationController] Fees found:', fees);
      return fees;
    } catch (error) {
      console.error('[AgisaIntegrationController] Error in getGlobalChangeFees:', error);
      throw error;
    }
  }

  @Patch('global-change/fees')
  @UseGuards(ApiKeyGuard)
  updateGlobalChangeFees(@Body() dto: { personalFee: number; businessFee: number; personalLimit: number; businessLimit: number; agentCommissionPercentage: number }) {
    return this.service.updateGlobalChangeFees(dto);
  }

  @Get('global-change/registrations')
  @UseGuards(ApiKeyGuard)
  getGlobalChangeRegistrations() {
    return this.service.getGlobalChangeRegistrations();
  }

  @Get('global-change/requests')
  @UseGuards(ApiKeyGuard)
  getGlobalChangeRequests() {
    return this.service.getGlobalChangeRequests();
  }

  @Post('global-change/approve')
  @UseGuards(ApiKeyGuard)
  approveGlobalChangeRegistration(@Body('id') id: string) {
    return this.service.approveGlobalChangeRegistration(id);
  }

  @Post('global-change/reject')
  @UseGuards(ApiKeyGuard)
  rejectGlobalChangeRegistration(@Body('id') id: string) {
    return this.service.rejectGlobalChangeRegistration(id);
  }

  @Get('fees')
  @UseGuards(ApiKeyGuard)
  getFintechFees() {
    return this.service.getFintechFees();
  }

  @Patch('fees')
  @UseGuards(ApiKeyGuard)
  updateFintechFees(
    @Body()
    dto: {
      remoteDepositFeeValue: number;
      remoteDepositFeeType: string;
      businessAccountFee: number;
      limits?: Array<{
        accountType: AccountType;
        monthlyLimit: number;
        transactionLimit: number;
      }>;
    },
  ) {
    return this.service.updateFintechFees(dto);
  }

  // -------------------------------------------------------------
  // Business Accounts Validation (Agisa admin)
  // -------------------------------------------------------------

  @Get('accounts/pending-business')
  @UseGuards(ApiKeyGuard)
  getPendingBusinessAccounts() {
    return this.service.getPendingBusinessAccounts();
  }

  @Patch('accounts/:id/status')
  @UseGuards(ApiKeyGuard)
  updateAccountStatus(
    @Param('id') id: string,
    @Body('status') status: 'ACTIVE' | 'REJECTED',
    @Body('rejectionReason') rejectionReason?: string,
    @Body('rejectName') rejectName?: boolean,
    @Body('rejectDocument') rejectDocument?: boolean,
  ) {
    return this.service.updateAccountStatus(id, status, rejectionReason, rejectName, rejectDocument);
  }

  // -------------------------------------------------------------
  // Barèm tari frè retrè ZoneCash
  // -------------------------------------------------------------

  @Get('withdrawal-fee-tiers')
  @UseGuards(ApiKeyGuard)
  getWithdrawalFeeTiers() {
    return this.service.getWithdrawalFeeTiers();
  }

  @Put('withdrawal-fee-tiers')
  @UseGuards(ApiKeyGuard)
  upsertWithdrawalFeeTiers(
    @Body('tiers') tiers: { minAmount: number; maxAmount: number | null; fee: number }[],
  ) {
    return this.service.upsertWithdrawalFeeTiers(tiers);
  }

  // Endpoint pou kliyan mobile wè tarif yo (JWT)
  @Get('fee-tiers')
  @UseGuards(JwtAuthGuard)
  getFeeTiersForClient() {
    return this.service.getWithdrawalFeeTiers();
  }

  // -------------------------------------------------------------
  // Barèm tari frè depo ZoneCash
  // -------------------------------------------------------------

  @Get('deposit-fee-tiers')
  @UseGuards(ApiKeyGuard)
  getDepositFeeTiers() {
    return this.service.getDepositFeeTiers();
  }

  @Put('deposit-fee-tiers')
  @UseGuards(ApiKeyGuard)
  upsertDepositFeeTiers(
    @Body('tiers') tiers: { minAmount: number; maxAmount: number | null; fee: number }[],
  ) {
    return this.service.upsertDepositFeeTiers(tiers);
  }

  // Endpoint pou kliyan mobile wè tarif depo yo (JWT)
  @Get('deposit-fee-tiers-client')
  @UseGuards(JwtAuthGuard)
  getDepositFeeTiersForClient() {
    return this.service.getDepositFeeTiers();
  }

  @Get('transfer-fee-tiers')
  @UseGuards(ApiKeyGuard)
  getTransferFeeTiers() {
    return this.service.getTransferFeeTiers();
  }

  @Put('transfer-fee-tiers')
  @UseGuards(ApiKeyGuard)
  upsertTransferFeeTiers(
    @Body('tiers') tiers: { minAmount: number; maxAmount: number | null; fee: number }[],
  ) {
    return this.service.upsertTransferFeeTiers(tiers);
  }

  // Endpoint pou kliyan mobile wè tarif transfert yo (JWT)
  @Get('transfer-fee-tiers-client')
  @UseGuards(JwtAuthGuard)
  getTransferFeeTiersForClient() {
    return this.service.getTransferFeeTiers();
  }

  @Patch('accounts/:id/block')
  @UseGuards(ApiKeyGuard)
  blockAccount(
    @Param('id') id: string,
    @Body() dto: {
      isBlocked: boolean;
      blockReason?: string;
      blockedAmount?: number;
      isDefinitivelyBlocked?: boolean;
      unblockAt?: string;
    },
  ) {
    return this.service.blockAccount(id, dto);
  }

  @Get('privacy-policy')
  @UseGuards(ApiKeyGuard)
  getPrivacyPolicy(@Query('lang') lang?: string) {
    return this.service.getPrivacyPolicy(lang);
  }

  @Post('privacy-policy')
  @UseGuards(ApiKeyGuard)
  updatePrivacyPolicy(
    @Body() body: { lang: string; title: string; lastUpdated: string; sections: any[] }
  ) {
    return this.service.updatePrivacyPolicy(body);
  }
}
